// Regression: leaving while a media toggle's permission prompt is pending
// resurrected capture after _cleanup().
//
// toggleVideo()/toggleScreenShare() only checked currentChannelId before
// awaiting getUserMedia()/getDisplayMedia(). Leaving during the prompt ran
// _cleanup(), which stopped the then-current streams, cleared peer
// connections and hid the previews -- but the pending toggle's stream did
// not exist yet. When the prompt resolved, the toggle assigned and
// published it (localVideoStream/screenStream), flipped isVideoEnabled/
// isScreenSharing back on and re-showed a preview tile in a session the
// user had already left: camera/screen capture left running with no call
// owning it, and a same-channel rejoin before the prompt resolved would
// have revived it there too. The toggles now capture a session generation
// (bumped by _cleanup) plus the channel id and release the just-acquired
// tracks when either changed across the await -- the same shape as the
// join-cancellation fix in voice-join-cancel-on-leave.test.mjs.
// Scalar/attribute assertions only -- no DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

function fakeTrack(kind) {
    return {
        kind,
        onended: null,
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
    // happy-dom type-checks HTMLMediaElement.srcObject; store fakes verbatim.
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
    let gdmImpl = () => Promise.reject(new Error('getDisplayMedia stub not armed'));
    const mediaDevices = {
        getUserMedia() { return gumImpl(); },
        getDisplayMedia() { return gdmImpl(); },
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
        armDisplayMedia(next) { gdmImpl = next; },
    };
}

function deferred() {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    return { promise, release };
}

test('leaving while the camera prompt is pending stops the acquired camera stream', async () => {
    const h = bootVoice();
    const pending = deferred();
    h.armUserMedia(() => pending.promise);

    const toggling = h.vm.toggleVideo();
    assert.equal(h.vm._videoToggleInProgress, true, 'camera toggle never entered its busy state');

    await h.vm.leaveChannel();
    assert.equal(h.vm.currentChannelId, null, 'leave did not clear the channel');
    const toastsAfterLeave = h.toasts.length;

    const track = fakeTrack('video');
    pending.release(fakeStream([track]));
    await toggling;

    assert.equal(track.stopped >= 1, true, 'camera acquired after leave was left running');
    assert.equal(h.vm.localVideoStream, null, 'camera stream retained after a cancelled toggle');
    assert.equal(h.vm.isVideoEnabled, false, 'camera repainted on after leave resurfaced it');
    assert.equal(h.vm._videoToggleInProgress, false, 'busy flag stuck after cancelled toggle');
    assert.equal(h.window.document.getElementById('voice-video-local'), null,
        'local preview tile resurrected after leave');
    const container = h.window.document.getElementById('voice-video-container');
    assert.equal(container.classList.contains('hidden'), true,
        'video container unhidden by a cancelled toggle');
    const btn = h.window.document.getElementById('voice-video-btn');
    assert.equal(btn.disabled, false, 'camera toggle left disabled after cancellation');
    assert.equal(btn.getAttribute('aria-pressed'), 'false',
        'camera toggle left pressed after cancellation');
    assert.equal(h.toasts.length, toastsAfterLeave,
        'cancelled toggle announced an error toast over the leave');

    // Clean retry: rejoining (even the same channel) starts the camera
    // normally, so the generation guard is per-session, not a latch.
    h.vm.currentChannelId = 'chan-1';
    const retryTrack = fakeTrack('video');
    h.armUserMedia(() => Promise.resolve(fakeStream([retryTrack])));
    await h.vm.toggleVideo();

    assert.equal(h.vm.isVideoEnabled, true, 'camera did not start on rejoin after cancellation');
    assert.equal(retryTrack.stopped, 0, 'retry camera tracks were stopped');
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'retry did not repaint pressed state');
});

test('leaving while the screen picker is pending stops the acquired screen stream', async () => {
    const h = bootVoice();
    const pending = deferred();
    h.armDisplayMedia(() => pending.promise);

    const toggling = h.vm.toggleScreenShare();
    assert.equal(h.vm._screenToggleInProgress, true, 'screen toggle never entered its busy state');

    await h.vm.leaveChannel();
    const toastsAfterLeave = h.toasts.length;

    const track = fakeTrack('video');
    pending.release(fakeStream([track]));
    await toggling;

    assert.equal(track.stopped >= 1, true, 'screen capture acquired after leave was left running');
    assert.equal(h.vm.screenStream, null, 'screen stream retained after a cancelled toggle');
    assert.equal(h.vm.isScreenSharing, false, 'screen share repainted on after leave resurfaced it');
    assert.equal(h.vm._screenToggleInProgress, false, 'busy flag stuck after cancelled toggle');
    assert.equal(h.window.document.getElementById('voice-screen-share'), null,
        'screen-share tile resurrected after leave');
    const btn = h.window.document.getElementById('voice-screen-btn');
    assert.equal(btn.disabled, false, 'screen toggle left disabled after cancellation');
    assert.equal(btn.getAttribute('aria-pressed'), 'false',
        'screen toggle left pressed after cancellation');
    assert.equal(h.toasts.length, toastsAfterLeave,
        'cancelled toggle announced an error toast over the leave');
});
