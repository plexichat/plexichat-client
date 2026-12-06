// Regression: the camera toggle had no busy state.
//
// toggleVideo() awaits navigator.mediaDevices.getUserMedia (the camera
// permission prompt, which can sit open for seconds), but nothing recorded
// the in-flight attempt: #voice-video-btn stayed enabled with no aria-busy,
// and a second click stacked a second getUserMedia whose stream overwrote
// localVideoStream, leaking the first stream's tracks (camera left running,
// owned by no tile). The toggle now guards re-entry, disables itself and
// sets aria-busy while pending, and releases both -- repainting aria-pressed
// from the real flag -- on every settle path, including a denied camera.
// Scalar/attribute assertions only -- no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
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

    let calls = 0;
    let impl = () => Promise.reject(new Error('media stub not armed'));
    const mediaDevices = {
        getUserMedia() {
            calls += 1;
            return impl();
        },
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
        calls: () => calls,
        arm(next) { impl = next; },
    };
}

function pendingStream() {
    let release;
    let rejectWith;
    const promise = new Promise((resolve, reject) => {
        release = resolve;
        rejectWith = reject;
    });
    return { promise, release, rejectWith };
}

test('in-flight camera toggle is busy, disabled, and ignores a second click', async () => {
    const h = bootVoice();
    const btn = h.window.document.getElementById('voice-video-btn');
    assert.ok(btn, 'video toggle exists');
    assert.equal(btn.disabled, false, 'toggle starts enabled');
    assert.notEqual(btn.getAttribute('aria-busy'), 'true', 'toggle starts not busy');

    const gate = pendingStream();
    h.arm(() => gate.promise);
    const first = h.vm.toggleVideo(); // suspends on getUserMedia

    assert.equal(h.vm._videoToggleInProgress, true, 'busy flag recorded while pending');
    assert.equal(btn.disabled, true, 'toggle disabled while the prompt is open');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'toggle announces busy while pending');
    assert.equal(h.calls(), 1, 'first click asked for the camera once');

    await h.vm.toggleVideo(); // overlapping click must be a no-op
    assert.equal(h.calls(), 1, 'second click stacked another getUserMedia prompt');

    gate.release(new h.window.MediaStream());
    await first;

    assert.equal(h.vm._videoToggleInProgress, false, 'busy flag cleared after settle');
    assert.equal(btn.disabled, false, 'toggle re-enabled after settle');
    assert.equal(btn.getAttribute('aria-busy'), 'false', 'busy cleared after settle');
    assert.equal(h.vm.isVideoEnabled, true, 'camera started');
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'pressed state repainted on');
});

test('denied camera releases the toggle, repaints pressed=false, and allows a retry', async () => {
    const h = bootVoice();
    const btn = h.window.document.getElementById('voice-video-btn');
    const gate = pendingStream();
    h.arm(() => gate.promise);
    const first = h.vm.toggleVideo();
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy while prompt pending');

    const denied = new Error('denied');
    denied.name = 'NotAllowedError';
    gate.rejectWith(denied);
    await first;

    assert.equal(h.vm._videoToggleInProgress, false, 'busy flag must not stick after denial');
    assert.equal(btn.disabled, false, 'toggle must not stay disabled after denial');
    assert.equal(btn.getAttribute('aria-busy'), 'false', 'aria-busy cleared after denial');
    assert.equal(h.vm.isVideoEnabled, false, 'denied camera falls back to off');
    assert.equal(btn.getAttribute('aria-pressed'), 'false',
        'pressed state repainted to the real (off) state, not left active');
    assert.equal(h.toasts.length >= 1, true, 'denial announced a toast');

    // A settled (failed) toggle is not stuck busy: the next click retries.
    h.arm(() => Promise.resolve(new h.window.MediaStream()));
    await h.vm.toggleVideo();
    assert.equal(h.calls(), 2, 'retry asked for the camera again');
    assert.equal(h.vm.isVideoEnabled, true, 'retry started the camera');
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'retry repainted pressed state');
});
