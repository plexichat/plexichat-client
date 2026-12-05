// Regression: a speaking participant's indicator must survive a genuine
// participant-strip rebuild, not just a memo-skipped tick.
//
// Speaking frames are edge-triggered (the sender only emits when its flag
// flips), and handleSpeakingUpdate used to only paint the DOM. Any real
// rebuild of the strip -- a peer joining/leaving or the local mute/ptt
// signature flipping -- recreated every row from the template, so a peer who
// was mid-speech lost both the speaking ring/glyph and the ", speaking"
// accessible name until their next speaking edge; for a long
// utterance that edge may not arrive for some time. The remote
// speaking flags are now kept in a bounded model map and reapplied when a
// row is (re)created; the map is cleared on peer removal and on cleanup.
// Scalar/attribute assertions only -- no happy-dom DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

class FakePC {
    constructor() { this.signalingState = 'stable'; }
    addTrack() { return {}; }
    getSenders() { return []; }
    close() {}
    setConfiguration() {}
    async createOffer() { return { type: 'offer', sdp: 'x' }; }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    addIceCandidate() {}
}

function bootVoice() {
    const window = new Window({ url: 'https://plexichat.example' });
    window.RTCPeerConnection = FakePC;
    window.getAvatarColor = () => '#5865f2';
    window.AppState = {
        currentUser: { id: '7', username: 'me' },
        ws: null,
        channels: {},
    };
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm.remoteStreams.set('peer-0', {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();
    return { vm, window };
}

function row(window, id) {
    return window.document.querySelector(`[data-voice-user="${id}"]`);
}

test('remote speaking indicator survives a membership-change rebuild', () => {
    const { vm, window } = bootVoice();

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    assert.equal(row(window, 'peer-0').classList.contains('speaking'), true);
    assert.equal(row(window, 'peer-0').getAttribute('aria-label'), 'User, speaking');

    // A second peer joining changes the render signature, forcing a real
    // rebuild of every row. The still-speaking peer must keep its cue.
    vm.remoteStreams.set('peer-1', {});
    vm._updateVoiceParticipants();

    assert.equal(row(window, 'peer-0').classList.contains('speaking'), true,
        'speaking ring/glyph must survive the rebuild');
    assert.equal(row(window, 'peer-0').getAttribute('aria-label'), 'User, speaking',
        'speaking accessible name must survive the rebuild');
    assert.equal(row(window, 'peer-1').classList.contains('speaking'), false,
        'the new peer was never marked speaking');
});

test('remote speaking indicator survives a local mute rebuild and clears on the stop edge', () => {
    const { vm, window } = bootVoice();

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    // Local mute is part of the render signature, so this rebuilds the strip.
    vm.isMuted = true;
    vm._updateVoiceParticipants();
    assert.equal(row(window, 'peer-0').classList.contains('speaking'), true,
        'local mute rebuild must not clear a remote speaker');

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: false });
    assert.equal(row(window, 'peer-0').classList.contains('speaking'), false);
    assert.equal(row(window, 'peer-0').getAttribute('aria-label'), 'User');

    // And a later rebuild must not resurrect the finished utterance.
    vm.remoteStreams.set('peer-1', {});
    vm._updateVoiceParticipants();
    assert.equal(row(window, 'peer-0').classList.contains('speaking'), false,
        'a stopped speaker must not reappear as speaking after a rebuild');
});

test('local speaking indicator is reapplied on rebuild', () => {
    const { vm, window } = bootVoice();

    vm.isSpeaking = true;
    vm.isMuted = true; // signature change forces a rebuild
    vm._updateVoiceParticipants();

    assert.equal(row(window, 'local').classList.contains('speaking'), true,
        'local speaking ring must survive the rebuild');
    assert.equal(row(window, 'local').getAttribute('aria-label'), 'You, speaking');
});

test('cleanup clears retained speaking flags so the next call starts silent', () => {
    const { vm, window } = bootVoice();

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    assert.equal(vm._remoteSpeaking.size, 1, 'speaking peer retained in the model map');

    vm._cleanup();

    assert.equal(vm._remoteSpeaking.size, 0, 'stale speaking flags must not leak into the next call');
    assert.equal(vm.isSpeaking, false);
});
