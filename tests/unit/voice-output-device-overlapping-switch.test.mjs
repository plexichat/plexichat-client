// Regression: two overlapping output-device switches raced each other.
//
// updateInputDevice() already serializes switches, but setOutputDevice()
// awaited setSinkId() per peer element with no serialization and no
// staleness guard. The settings speaker picker can fire again while an
// earlier switch is still pending on some element; the two loops then
// interleave per element, so each element's final sink depends on which
// loop reached it last. One peer could stay on the old headset while
// another landed on the new speakers, even though storage and the picker
// both say the newest device. Switches are now serialized on a chain: a
// queued switch touches no element until the earlier switch settles, and
// generation/channel captured at call time keep a switch queued before a
// leave from retargeting a rejoined session's elements.
// Scalar/attribute assertions only -- no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    Object.defineProperty(window.HTMLMediaElement.prototype, 'srcObject', {
        get() { return this._fakeSrcObject || null; },
        set(value) { this._fakeSrcObject = value; },
        configurable: true,
    });
    window.RTCPeerConnection = class {
        constructor() { this.signalingState = 'stable'; }
        addTrack() { return {}; }
        getSenders() { return []; }
        close() {}
        setConfiguration() {}
        async createOffer() { return { type: 'offer', sdp: 'x' }; }
        async setLocalDescription() {}
        async setRemoteDescription() {}
        addIceCandidate() {}
    };
    window.getAvatarColor = () => '#5865f2';
    window.showToast = () => {};
    window.AppState = {
        currentUser: { id: '7', username: 'me' },
        ws: null,
        channels: {},
    };
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);
    const contentArea = window.document.createElement('div');
    contentArea.className = 'content-area';
    window.document.body.appendChild(contentArea);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm._setupVoiceUI();
    return { vm, window, applied: [] };
}

function deferred() {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    return { promise, release };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// One remote peer: an audio element whose setSinkId parks until released
// (and applies the sink only then), mirroring the gated replaceTrack in
// the input-switch test. `rejectFor` makes that device fail immediately.
function addPeer(h, peerId, { rejectFor = null } = {}) {
    const el = h.window.document.createElement('audio');
    el.id = `voice-audio-${peerId}`;
    h.window.document.body.appendChild(el);
    const pending = [];
    el._appliedSink = null;
    el._sinkCalls = [];
    el.setSinkId = (deviceId) => {
        el._sinkCalls.push(deviceId);
        if (deviceId === rejectFor) return Promise.reject(new Error('sink gone'));
        const gate = deferred();
        pending.push({ deviceId, release: gate.release });
        return gate.promise.then(() => {
            el._appliedSink = deviceId;
            h.applied.push(`${peerId}:${deviceId}`);
        });
    };
    h.vm.remoteStreams.set(peerId, {});
    return { el, pending };
}

// Release parked setSinkId gates until every given switch settles.
async function settleSwitches(switches, peers) {
    const flags = switches.map(() => false);
    switches.forEach((p, i) => {
        p.then(() => { flags[i] = true; }, () => { flags[i] = true; });
    });
    for (let i = 0; i < 50 && !flags.every(Boolean); i++) {
        await tick();
        for (const { pending } of peers) {
            while (pending.length) {
                pending.shift().release();
                await tick();
            }
        }
    }
    assert.equal(flags.every(Boolean), true, 'switches never settled');
}

test('overlapping output switches leave every peer on the newest device', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    const p1 = addPeer(h, 'peer-1');
    const p2 = addPeer(h, 'peer-2');

    const switchA = h.vm.setOutputDevice('headset');
    await tick(); // A parks inside peer-1's setSinkId
    const switchB = h.vm.setOutputDevice('speakers');
    await tick();

    // Serialization: B has touched nothing while A is still in flight.
    // Under the old code B's loop reached peer-1 first and the two loops
    // then interleaved, leaving a per-element mix of headset/speakers.
    assert.deepEqual(p1.el._sinkCalls, ['headset'], 'queued switch called peer-1 early');
    assert.deepEqual(p2.el._sinkCalls, [], 'queued switch called peer-2 early');

    await settleSwitches([switchA, switchB], [p1, p2]);
    await switchA;
    await switchB;

    assert.deepEqual(h.applied, [
        'peer-1:headset', 'peer-2:headset',
        'peer-1:speakers', 'peer-2:speakers',
    ]);
    assert.equal(p1.el._appliedSink, 'speakers', 'peer-1 left on the superseded device');
    assert.equal(p2.el._appliedSink, 'speakers', 'peer-2 left on the superseded device');
});

test('a switch queued before leave/rejoin does not retarget the new session', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    const first1 = addPeer(h, 'peer-1');
    const first2 = addPeer(h, 'peer-2');

    const switchA = h.vm.setOutputDevice('headset');
    await tick(); // A parks inside peer-1's setSinkId
    const switchB = h.vm.setOutputDevice('speakers');

    await h.vm.leaveChannel();
    h.vm.currentChannelId = 'chan-1';
    const rejoined1 = addPeer(h, 'peer-1');
    const rejoined2 = addPeer(h, 'peer-2');

    // Release the left session's parked sink; A may finish on its detached
    // element, but neither stale switch may touch the rejoined elements.
    await settleSwitches([switchA, switchB], [first1, first2, rejoined1, rejoined2]);
    await switchA;
    await switchB;

    assert.deepEqual(rejoined1.el._sinkCalls, [], 'stale switch retargeted rejoined peer-1');
    assert.deepEqual(rejoined2.el._sinkCalls, [], 'stale switch retargeted rejoined peer-2');
    assert.equal(rejoined1.el._appliedSink, null, 'stale switch set rejoined peer-1 sink');
    assert.equal(rejoined2.el._appliedSink, null, 'stale switch set rejoined peer-2 sink');

    // The chain is not stranded: a fresh switch in the new session applies.
    const switchC = h.vm.setOutputDevice('usb-dac');
    await settleSwitches([switchC], [rejoined1, rejoined2]);
    await switchC;
    assert.equal(rejoined1.el._appliedSink, 'usb-dac', 'fresh switch did not apply to peer-1');
    assert.equal(rejoined2.el._appliedSink, 'usb-dac', 'fresh switch did not apply to peer-2');
});

test('a failing sink for one peer does not strand the other switches', async () => {
    const h = bootVoice();
    h.vm.currentChannelId = 'chan-1';
    const p1 = addPeer(h, 'peer-1', { rejectFor: 'headset' });
    const p2 = addPeer(h, 'peer-2');

    const switchA = h.vm.setOutputDevice('headset');
    const switchB = h.vm.setOutputDevice('speakers');
    await settleSwitches([switchA, switchB], [p1, p2]);
    await switchA;
    await switchB;

    assert.deepEqual(p1.el._sinkCalls, ['headset', 'speakers']);
    assert.equal(p1.el._appliedSink, 'speakers', 'peer-1 missed the newest device after a failure');
    assert.equal(p2.el._appliedSink, 'speakers', 'peer-2 missed the newest device');
    assert.deepEqual(h.applied, [
        'peer-2:headset', 'peer-1:speakers', 'peer-2:speakers',
    ]);
});
