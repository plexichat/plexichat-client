// Regression: leaving voice while an input-device switch is pending
// resurrected / leaked microphone capture after _cleanup().
//
// updateInputDevice() only checked localStream before awaiting
// getUserMedia(). Leaving during the prompt ran _cleanup(), which stopped
// the then-current stream, closed the peer connections and set
// localStream = null -- but the pending switch's stream did not exist yet.
// When the prompt resolved, the switch dereferenced the (now null)
// localStream (throwing, and leaking the just-acquired mic tracks) or, if
// the user had rejoined -- even the same channel -- stopped the new
// session's stream and overwrote it with the stale switch. Leaving during
// a sender.replaceTrack() await had the same failure after the loop. The
// switch now captures the session generation (bumped by _cleanup) plus
// channel/stream before its awaits and releases the just-acquired tracks
// when any changed -- the same shape as the toggleVideo fix in
// voice-media-toggle-leave-cancel.test.mjs.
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

function fakePeer(replaceTrackImpl) {
    const replacedWith = [];
    const pc = {
        closed: 0,
        close() { this.closed += 1; },
        getSenders() {
            return [{
                track: { kind: 'audio' },
                replaceTrack: replaceTrackImpl || (async (track) => { replacedWith.push(track); }),
            }];
        },
    };
    return { pc, replacedWith };
}

function joinSession(vm, channelId = 'chan-1') {
    const track = fakeTrack('audio');
    const stream = fakeStream([track]);
    vm.currentChannelId = channelId;
    vm.localStream = stream;
    return { track, stream };
}

test('leaving while the input-device getUserMedia is pending stops the acquired mic', async () => {
    const h = bootVoice();
    const old = joinSession(h.vm);
    const { pc, replacedWith } = fakePeer();
    h.vm.peerConnections.set('peer-1', pc);

    const pending = deferred();
    h.armUserMedia(() => pending.promise);
    const switching = h.vm.updateInputDevice('dev-2');

    await h.vm.leaveChannel();
    assert.equal(h.vm.currentChannelId, null, 'leave did not clear the channel');
    assert.equal(h.vm.localStream, null, 'leave did not clear the local stream');

    const newTrack = fakeTrack('audio');
    pending.release(fakeStream([newTrack]));
    await switching; // must resolve, not throw dereferencing the null stream

    assert.equal(newTrack.stopped >= 1, true, 'mic acquired after leave was left running');
    assert.equal(h.vm.localStream, null, 'stale switch stream retained after leave');
    assert.equal(replacedWith.length, 0, 'stale switch published a track after leave');
    assert.equal(old.track.stopped >= 1, true, 'original mic was not stopped by leave');
});

test('leaving during replaceTrack stops the new mic instead of dereferencing the cleared stream', async () => {
    const h = bootVoice();
    joinSession(h.vm);

    const replacing = deferred();
    const { pc } = fakePeer(() => replacing.promise);
    h.vm.peerConnections.set('peer-1', pc);

    const newTrack = fakeTrack('audio');
    h.armUserMedia(() => Promise.resolve(fakeStream([newTrack])));
    const switching = h.vm.updateInputDevice('dev-2');
    // Let getUserMedia resolve and replaceTrack be entered.
    await new Promise((resolve) => setTimeout(resolve, 0));

    await h.vm.leaveChannel();
    assert.equal(h.vm.localStream, null, 'leave did not clear the local stream');

    replacing.release();
    await switching; // must resolve, not throw on this.localStream.getAudioTracks()

    assert.equal(newTrack.stopped >= 1, true, 'mic switched during leave was left running');
    assert.equal(h.vm.localStream, null, 'stale switch stream retained after leave');
});

test('rejoining the same channel does not let a stale switch overwrite the new session', async () => {
    const h = bootVoice();
    joinSession(h.vm);

    const pending = deferred();
    h.armUserMedia(() => pending.promise);
    const switching = h.vm.updateInputDevice('dev-2');

    await h.vm.leaveChannel();
    // Rejoin (even the same channel) before the prompt resolves.
    const rejoined = joinSession(h.vm, 'chan-1');
    const { pc, replacedWith } = fakePeer();
    h.vm.peerConnections.set('peer-9', pc);

    const newTrack = fakeTrack('audio');
    pending.release(fakeStream([newTrack]));
    await switching;

    assert.equal(newTrack.stopped >= 1, true, 'stale switch mic was left running');
    assert.equal(h.vm.localStream, rejoined.stream, 'stale switch overwrote the rejoined session stream');
    assert.equal(rejoined.track.stopped, 0, 'stale switch stopped the rejoined session mic');
    assert.equal(replacedWith.length, 0, 'stale switch published into the rejoined session');
});

test('input-device switch still completes in the same session', async () => {
    const h = bootVoice();
    const old = joinSession(h.vm);
    const { pc, replacedWith } = fakePeer();
    h.vm.peerConnections.set('peer-1', pc);

    const newTrack = fakeTrack('audio');
    const newStream = fakeStream([newTrack]);
    h.armUserMedia(() => Promise.resolve(newStream));
    await h.vm.updateInputDevice('dev-2');

    assert.equal(h.vm.localStream, newStream, 'same-session switch did not install the new stream');
    assert.equal(replacedWith.length, 1, 'same-session switch did not publish the new track');
    assert.equal(replacedWith[0], newTrack, 'same-session switch published the wrong track');
    assert.equal(old.track.stopped >= 1, true, 'same-session switch did not stop the old mic');
    assert.equal(newTrack.stopped, 0, 'same-session switch stopped its own new mic');
});
