// Regression: the saved-speaker seed added for fresh sessions only ever
// fired once per VoiceManager lifetime. _addRemoteAudio seeds
// _outputDeviceId from `plexichat-voice-speaker` while it is undefined
// (no switch and no seed yet), but _cleanup() -- which runs on every
// leave, watchdog timeout and failed join -- never restored it to
// undefined. So in a long-lived tab the second and later sessions kept
// the first session's sink even when the saved preference had since
// changed without this tab's picker firing setOutputDevice: another tab
// changed the speaker, or settings enumeration cleared a stale saved id
// via removeStorage (populateDeviceSelect) with no picker change event.
// Peers joining the fresh session then played on the previous session's
// device while storage and the picker named the new/default one.
//
// _cleanup now resets _outputDeviceId to undefined alongside the other
// per-session state, so the next session's first peer re-seeds from the
// current saved preference. Within a session nothing changes: an
// explicit switch still records a string and blocks the seed.
// Scalar assertions only -- no DOM deep diffs.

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
    window.HTMLMediaElement.prototype.setSinkId = function (deviceId) {
        this._appliedSink = deviceId;
        this._sinkCalls = [...(this._sinkCalls || []), deviceId];
        return Promise.resolve();
    };
    return { vm, window };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// The voice-source harness stubs readStorage to always miss; swap in a
// storage whose saved speaker this test can change between sessions,
// i.e. a write that does not come through this tab's own picker.
function saveSpeaker(h, deviceId) {
    h.window.readStorage = (key, fallback = null) =>
        key === 'plexichat-voice-speaker' ? deviceId : fallback;
}

// Join a session with one mesh peer and return its audio element.
async function joinWithPeer(h, channelId, peerId) {
    h.vm.currentChannelId = channelId;
    h.vm.remoteStreams.set(peerId, {});
    h.vm._addRemoteAudio(peerId, {});
    await tick();
    return h.window.document.getElementById(`voice-audio-${peerId}`);
}

test('a peer in a second session inherits the speaker saved since the first session', async () => {
    const h = bootVoice();
    saveSpeaker(h, 'headset');

    const first = await joinWithPeer(h, 'chan-1', 'peer-1');
    assert.equal(first._appliedSink, 'headset', 'first session did not seed the saved speaker');

    // Leave, then the saved preference changes outside this tab's picker
    // (other tab, stale-id clearing): storage now names another device.
    h.vm._cleanup();
    assert.equal(h.vm._outputDeviceId, undefined, 'cleanup left the previous session sink recorded');
    saveSpeaker(h, 'speakers');

    const second = await joinWithPeer(h, 'chan-2', 'peer-2');
    assert.equal(second._appliedSink, 'speakers', 'second session reused the first session sink instead of the newly saved speaker');
});

test('a peer in a fresh session stays on the default sink after the saved speaker is cleared', async () => {
    const h = bootVoice();
    saveSpeaker(h, 'headset');

    const first = await joinWithPeer(h, 'chan-1', 'peer-1');
    assert.equal(first._appliedSink, 'headset', 'first session did not seed the saved speaker');

    // The saved id goes away between sessions (unplugged device cleared
    // by settings enumeration): storage now means the default device.
    h.vm._cleanup();
    saveSpeaker(h, '');

    const second = await joinWithPeer(h, 'chan-2', 'peer-2');
    assert.equal(second._appliedSink, undefined, 'cleared saved speaker was resurrected from the previous session');
});
