// Regression: a camera failure AFTER capture succeeded leaked the stream.
//
// toggleVideo() assigns localVideoStream, then publishes its tracks via
// pc.addTrack(), shows the preview, and announces voice state -- all inside
// the same try whose catch only flipped isVideoEnabled=false and toasted.
// A throw after getUserMedia resolved (addTrack rejecting a sender, the
// preview wiring, or _sendVoiceStateUpdate) therefore left a live camera
// stream in localVideoStream with the toggle repainted off: the camera kept
// running owned by no tile state, and the next successful start overwrote
// localVideoStream without stopping the first stream's tracks -- the same
// leak the screen-share fix (voice-screen-share-toggle-busy.test.mjs) closed
// for toggleScreenShare by stopping/clearing the acquired stream and hiding
// its preview in the catch. The camera toggle now mirrors that cleanup.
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

function fakeVideoStream(tracks) {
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

test('addTrack throwing after capture stops and clears the acquired camera stream', async () => {
    const h = bootVoice();
    const btn = h.window.document.getElementById('voice-video-btn');
    h.vm.peerConnections.set('peer-1', {
        addTrack() { throw new Error('sender rejected'); },
        getSenders() { return []; },
    });

    const track = fakeTrack();
    const stream = fakeVideoStream([track]);
    h.arm(() => Promise.resolve(stream));
    await h.vm.toggleVideo();

    assert.equal(track.stopped >= 1, true, 'acquired camera tracks stopped on post-capture failure');
    assert.equal(h.vm.localVideoStream, null, 'no phantom camera stream retained after failure');
    assert.equal(h.vm.isVideoEnabled, false, 'camera falls back to off');
    assert.equal(h.vm._videoToggleInProgress, false, 'busy flag cleared after failure');
    assert.equal(btn.disabled, false, 'toggle re-enabled after failure');
    assert.equal(btn.getAttribute('aria-busy'), 'false', 'aria-busy cleared after failure');
    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'pressed state repainted off after failure');
    assert.equal(h.toasts.length >= 1, true, 'failure announced a toast');

    // A settled (failed) toggle is not stuck busy and owns no stale stream:
    // the next click acquires a fresh camera and starts cleanly once the
    // peer connection accepts tracks again.
    h.vm.peerConnections.set('peer-1', {
        addTrack() { return {}; },
        getSenders() { return []; },
    });
    const retryTrack = fakeTrack();
    h.arm(() => Promise.resolve(fakeVideoStream([retryTrack])));
    await h.vm.toggleVideo();
    assert.equal(h.calls(), 2, 'retry asked for the camera again');
    assert.equal(h.vm.isVideoEnabled, true, 'retry started the camera');
    assert.equal(retryTrack.stopped, 0, 'retry tracks left running');
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'retry repainted pressed state');
});

test('a failure after the preview is shown stops tracks and removes the preview tile', async () => {
    const h = bootVoice();
    // The preview is shown before _sendVoiceStateUpdate runs, so a throw
    // there leaves a live tile unless the catch tears it down (mirroring
    // _hideScreenShare in toggleScreenShare's catch).
    h.vm._sendVoiceStateUpdate = () => { throw new Error('signalling gone'); };

    const track = fakeTrack();
    h.arm(() => Promise.resolve(fakeVideoStream([track])));
    await h.vm.toggleVideo();

    assert.equal(track.stopped >= 1, true, 'acquired camera tracks stopped on post-preview failure');
    assert.equal(h.vm.localVideoStream, null, 'no phantom camera stream retained after failure');
    assert.equal(h.vm.isVideoEnabled, false, 'camera falls back to off');
    assert.equal(h.window.document.getElementById('voice-video-local'), null,
        'local preview tile removed on failure');
    const container = h.window.document.getElementById('voice-video-container');
    assert.equal(container.classList.contains('hidden'), true,
        'video container hidden again once its last tile is removed');
});
