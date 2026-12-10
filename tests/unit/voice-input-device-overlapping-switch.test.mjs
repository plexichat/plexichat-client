// Regression: two overlapping input-device switches raced each other.
//
// updateInputDevice() captured the session generation, channel and
// previous stream at call time and rechecked them after each await. That
// catches a leave/rejoin, but two switches started in the same session
// (the settings picker can fire again while the first switch's
// getUserMedia prompt or a sender.replaceTrack() is still pending)
// captured the *same* previous stream, so neither ever observed the
// other as stale. The switch whose replaceTrack finished last could
// stop its own just-published track and leave a peer sender pointing at
// that stopped track while localStream held the other switch's stream
// -- peers then heard silence from a device the UI claims is live.
// Switches are now serialized: a queued switch captures its previous
// stream only when it runs, after the earlier switch has installed its
// stream and replaced every sender.
// Scalar/attribute assertions only -- no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function fakeTrack(kind) {
    return {
        kind,
        enabled: true,
        stopped: 0,
        stop() { this.stopped += 1; },
    };
}

function fakeStream(tracks) {
    return {
        getTracks() { return tracks; },
        getVideoTracks() { return tracks.filter((t) => t.kind === 'video'); },
        getAudioTracks() { return tracks.filter((t) => t.kind === 'audio'); },
    };
}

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
    const toasts = [];
    window.showToast = (message, type) => { toasts.push({ message, type }); };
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
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();

    let gumImpl = () => Promise.reject(new Error('getUserMedia stub not armed'));
    const mediaDevices = {
        getUserMedia() { return gumImpl(); },
        getDisplayMedia: () => Promise.reject(new Error('not needed')),
    };
    try {
        Object.defineProperty(window.navigator, 'mediaDevices', {
            value: mediaDevices, configurable: true,
        });
    } catch {
        window.navigator.mediaDevices = mediaDevices;
    }

    return {
        vm, window, toasts,
        armUserMedia(next) { gumImpl = next; },
    };
}

function deferred() {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    return { promise, release };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// A peer whose sender track is assigned only when its replaceTrack
// resolves, so the test controls completion order explicitly. Every
// replaceTrack call is parked in `pending` until released.
function fakePeer(initialTrack) {
    const pending = [];
    const sender = {
        track: initialTrack,
        replaceTrack(track) {
            const gate = deferred();
            pending.push({ track, release: gate.release });
            return gate.promise.then(() => { sender.track = track; });
        },
    };
    const pc = {
        closed: 0,
        close() { this.closed += 1; },
        getSenders() { return [sender]; },
    };
    return { pc, sender, pending };
}

function joinSession(vm, channelId = 'chan-1') {
    const track = fakeTrack('audio');
    const stream = fakeStream([track]);
    vm.currentChannelId = channelId;
    vm.localStream = stream;
    return { track, stream };
}

// Release parked replaceTrack gates newest-first until every given
// switch settles. Newest-first is the interleaving that corrupted the
// sender track under the old code (the later switch installs first,
// then the earlier switch's replaceTrack lands on top of it).
async function settleSwitches(switches, pendingReplaces) {
    const flags = switches.map(() => false);
    switches.forEach((p, i) => {
        p.then(() => { flags[i] = true; }, () => { flags[i] = true; });
    });
    for (let i = 0; i < 50 && !flags.every(Boolean); i++) {
        await tick();
        while (pendingReplaces.length) {
            pendingReplaces.pop().release();
            await tick();
        }
    }
    assert.equal(flags.every(Boolean), true, 'switches never settled');
}

test('overlapping switches leave the sender on the newest live track', async () => {
    const h = bootVoice();
    const old = joinSession(h.vm);
    const { pc, sender, pending } = fakePeer(old.track);
    h.vm.peerConnections.set('peer-1', pc);

    const trackA = fakeTrack('audio');
    const streamA = fakeStream([trackA]);
    const trackB = fakeTrack('audio');
    const streamB = fakeStream([trackB]);
    const streams = [streamA, streamB];
    h.armUserMedia(() => Promise.resolve(streams.shift()));

    const switchingA = h.vm.updateInputDevice('dev-2');
    await tick(); // A acquires dev-2 and parks inside replaceTrack
    const switchingB = h.vm.updateInputDevice('dev-3');
    await settleSwitches([switchingA, switchingB], pending);
    await switchingA;
    await switchingB;

    assert.equal(h.vm.localStream, streamB, 'newest switch did not install its stream');
    assert.equal(sender.track, trackB, 'sender was left on the superseded switch track');
    assert.equal(trackB.stopped, 0, 'newest switch track was stopped');
    assert.equal(trackA.stopped >= 1, true, 'superseded switch track was not stopped');
    assert.equal(old.track.stopped >= 1, true, 'original mic was not stopped');
});

test('a switch queued before leave/rejoin does not publish into the new session', async () => {
    const h = bootVoice();
    const old = joinSession(h.vm);
    const first = fakePeer(old.track);
    h.vm.peerConnections.set('peer-1', first.pc);

    // Every getUserMedia call parks until released.
    const gumGates = [];
    h.armUserMedia(() => {
        const gate = deferred();
        gumGates.push(gate);
        return gate.promise;
    });

    const switchingA = h.vm.updateInputDevice('dev-2');
    const switchingB = h.vm.updateInputDevice('dev-3');
    await tick();

    await h.vm.leaveChannel();
    const rejoined = joinSession(h.vm, 'chan-1');
    const second = fakePeer(rejoined.track);
    h.vm.peerConnections.set('peer-9', second.pc);

    const trackA = fakeTrack('audio');
    const trackB = fakeTrack('audio');
    const acquired = [fakeStream([trackA]), fakeStream([trackB])];
    // Release prompts as they appear (a serialized switch may only issue
    // its prompt after the earlier one settles).
    const flags = [false, false];
    [switchingA, switchingB].forEach((p, i) => {
        p.then(() => { flags[i] = true; }, () => { flags[i] = true; });
    });
    for (let i = 0; i < 50 && !flags.every(Boolean); i++) {
        await tick();
        while (gumGates.length && acquired.length) {
            gumGates.shift().release(acquired.shift());
            await tick();
        }
        while (first.pending.length) first.pending.pop().release();
        while (second.pending.length) second.pending.pop().release();
    }
    assert.equal(flags.every(Boolean), true, 'switches never settled');

    assert.equal(h.vm.localStream, rejoined.stream, 'stale switch overwrote the rejoined stream');
    assert.equal(rejoined.track.stopped, 0, 'stale switch stopped the rejoined mic');
    assert.equal(second.sender.track, rejoined.track, 'stale switch published into the rejoined session');
    assert.equal(trackA.stopped >= 1, true, 'mic acquired for the left session was left running');
});

test('a rejected first switch does not strand a queued second switch', async () => {
    const h = bootVoice();
    const old = joinSession(h.vm);
    const { pc, sender, replacedWith } = (() => {
        const replaced = [];
        const s = {
            track: old.track,
            replaceTrack: async (track) => { replaced.push(track); s.track = track; },
        };
        return {
            pc: { close() {}, getSenders() { return [s]; } },
            sender: s,
            replacedWith: replaced,
        };
    })();
    h.vm.peerConnections.set('peer-1', pc);

    const trackB = fakeTrack('audio');
    const streamB = fakeStream([trackB]);
    let calls = 0;
    h.armUserMedia(() => {
        calls += 1;
        return calls === 1
            ? Promise.reject(new Error('device gone'))
            : Promise.resolve(streamB);
    });

    const switchingA = h.vm.updateInputDevice('dev-2');
    const switchingB = h.vm.updateInputDevice('dev-3');
    const outcomeA = await switchingA.then(() => 'resolved', () => 'rejected');
    await switchingB;

    assert.equal(outcomeA, 'rejected', 'first switch rejection was swallowed');
    assert.equal(h.vm.localStream, streamB, 'queued switch did not install after the first rejected');
    assert.equal(sender.track, trackB, 'queued switch did not publish its track');
    assert.equal(replacedWith.length, 1, 'queued switch published the wrong number of tracks');
    assert.equal(trackB.stopped, 0, 'queued switch track was stopped');
    assert.equal(old.track.stopped >= 1, true, 'original mic was not stopped');
});
