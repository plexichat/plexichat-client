// Regression: the screen-share toggle had no busy state.
//
// toggleScreenShare() awaits navigator.mediaDevices.getDisplayMedia (the
// share picker, which can sit open for seconds), but nothing recorded the
// in-flight attempt: #voice-screen-btn stayed enabled with no aria-busy, and
// a second click stacked a second getDisplayMedia whose stream overwrote
// screenStream, leaking the first stream's tracks (capture left running,
// owned by no preview tile, published twice to peers). The camera toggle
// already guards this exact shape (voice-video-toggle-busy.test.mjs); the
// screen toggle now does too, and releases/repaints on every settle path --
// including a denied picker, which previously left the button .active.
// It also covers the track.onended wiring: an ended event from a replaced
// (stale) stream must not stop the share that superseded it, and a capture
// with no video track must not throw into the permission-error path.
// Scalar/attribute assertions only -- no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function fakeTrack() {
    return {
        kind: 'video',
        onended: null,
        stopped: 0,
        stop() { this.stopped += 1; },
    };
}

function fakeShareStream(tracks) {
    return {
        getTracks() { return tracks; },
        getVideoTracks() { return tracks.filter((t) => t.kind === 'video'); },
    };
}

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    // happy-dom type-checks HTMLMediaElement.srcObject (and its MediaStream
    // has no getTracks), so plain fake capture streams cannot reach the
    // preview path. Store the assigned value verbatim instead.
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

    let calls = 0;
    let impl = () => Promise.reject(new Error('media stub not armed'));
    const mediaDevices = {
        getDisplayMedia() {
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

test('in-flight screen-share toggle is busy, disabled, and ignores a second click', async () => {
    const h = bootVoice();
    const btn = h.window.document.getElementById('voice-screen-btn');
    assert.ok(btn, 'screen-share toggle exists');
    assert.equal(btn.disabled, false, 'toggle starts enabled');
    assert.notEqual(btn.getAttribute('aria-busy'), 'true', 'toggle starts not busy');

    const track = fakeTrack();
    const stream = fakeShareStream([track]);
    const gate = pendingStream();
    h.arm(() => gate.promise);
    const first = h.vm.toggleScreenShare(); // suspends on getDisplayMedia

    assert.equal(h.vm._screenToggleInProgress, true, 'busy flag recorded while pending');
    assert.equal(btn.disabled, true, 'toggle disabled while the picker is open');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'toggle announces busy while pending');
    assert.equal(h.calls(), 1, 'first click asked for the display once');

    await h.vm.toggleScreenShare(); // overlapping click must be a no-op
    assert.equal(h.calls(), 1, 'second click stacked another getDisplayMedia prompt');

    gate.release(stream);
    await first;

    assert.equal(h.vm._screenToggleInProgress, false, 'busy flag cleared after settle');
    assert.equal(btn.disabled, false, 'toggle re-enabled after settle');
    assert.equal(btn.getAttribute('aria-busy'), 'false', 'busy cleared after settle');
    assert.equal(h.vm.isScreenSharing, true, 'screen share started');
    assert.equal(h.vm.screenStream, stream, 'the one acquired stream is the live one');
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'pressed state repainted on');
    assert.ok(h.window.document.getElementById('voice-screen-share'), 'preview tile shown');
});

test('denied screen picker releases the toggle, repaints pressed=false, and allows a retry', async () => {
    const h = bootVoice();
    const btn = h.window.document.getElementById('voice-screen-btn');
    const gate = pendingStream();
    h.arm(() => gate.promise);
    const first = h.vm.toggleScreenShare();
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy while picker pending');

    const denied = new Error('denied');
    denied.name = 'NotAllowedError';
    gate.rejectWith(denied);
    await first;

    assert.equal(h.vm._screenToggleInProgress, false, 'busy flag must not stick after denial');
    assert.equal(btn.disabled, false, 'toggle must not stay disabled after denial');
    assert.equal(btn.getAttribute('aria-busy'), 'false', 'aria-busy cleared after denial');
    assert.equal(h.vm.isScreenSharing, false, 'denied picker falls back to off');
    assert.equal(h.vm.screenStream, null, 'no phantom stream retained after denial');
    assert.equal(btn.getAttribute('aria-pressed'), 'false',
        'pressed state repainted to the real (off) state, not left active');
    assert.equal(h.toasts.length >= 1, true, 'denial announced a toast');
    assert.match(h.toasts[0].message, /denied/i, 'toast names the denial');

    // A settled (failed) toggle is not stuck busy: the next click retries.
    h.arm(() => Promise.resolve(fakeShareStream([fakeTrack()])));
    await h.vm.toggleScreenShare();
    assert.equal(h.calls(), 2, 'retry asked for the display again');
    assert.equal(h.vm.isScreenSharing, true, 'retry started the share');
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'retry repainted pressed state');
});

test('a stale track onended cannot stop the share that replaced it', async () => {
    const h = bootVoice();
    const firstTrack = fakeTrack();
    h.arm(() => Promise.resolve(fakeShareStream([firstTrack])));
    await h.vm.toggleScreenShare();
    assert.equal(h.vm.isScreenSharing, true, 'first share started');
    assert.equal(typeof firstTrack.onended, 'function', 'browser-stop handler wired');

    // User stops via the toggle, then starts a fresh share.
    await h.vm.toggleScreenShare();
    assert.equal(h.vm.isScreenSharing, false, 'first share stopped via toggle');
    assert.equal(firstTrack.stopped >= 1, true, 'first tracks stopped');

    const secondTrack = fakeTrack();
    h.arm(() => Promise.resolve(fakeShareStream([secondTrack])));
    await h.vm.toggleScreenShare();
    assert.equal(h.vm.isScreenSharing, true, 'second share started');

    // A late ended event from the replaced stream must be ignored.
    firstTrack.onended();
    assert.equal(h.vm.isScreenSharing, true, 'stale onended did not stop the live share');
    assert.equal(secondTrack.stopped, 0, 'live tracks untouched by stale event');

    // The live stream's own ended event still stops it (browser UI stop).
    secondTrack.onended();
    // onended fire-and-forgets the async toggle; let it settle.
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    assert.equal(h.vm.isScreenSharing, false, 'live onended stopped the share');
});

test('a capture with no video track starts without throwing', async () => {
    const h = bootVoice();
    const audioTrack = { kind: 'audio', onended: null, stopped: 0, stop() { this.stopped += 1; } };
    h.arm(() => Promise.resolve(fakeShareStream([audioTrack])));
    await h.vm.toggleScreenShare();
    assert.equal(h.vm.isScreenSharing, true, 'share started despite no video track');
    assert.equal(h.toasts.length, 0, 'no spurious permission-error toast');
});
