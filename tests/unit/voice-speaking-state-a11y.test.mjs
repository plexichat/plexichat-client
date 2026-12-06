// A11Y regression: a speaking participant was signalled only by a CSS class
// (and a decorative, aria-hidden level meter), so assistive tech had no way to
// tell who was talking. Mirror the discrete speaking flag onto each
// participant row's accessible name, without a chatty live region.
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

test('remote speaking state is exposed on the row accessible name', () => {
    const { vm, window } = bootVoice();
    const row = window.document.querySelector('[data-voice-user="peer-0"]');
    assert.ok(row, 'remote participant row exists');
    assert.equal(row.getAttribute('aria-label'), 'User', 'initial label');
    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    assert.equal(row.classList.contains('speaking'), true, 'speaking class on');
    assert.equal(row.getAttribute('aria-label'), 'User, speaking');
    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: false });
    assert.equal(row.classList.contains('speaking'), false, 'speaking class off');
    assert.equal(row.getAttribute('aria-label'), 'User', 'label restored');
});

test('repeated speaking frames do not duplicate the accessible suffix', () => {
    const { vm, window } = bootVoice();
    const row = window.document.querySelector('[data-voice-user="peer-0"]');
    assert.ok(row, 'remote participant row exists');
    for (let i = 0; i < 5; i += 1) {
        vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    }
    assert.equal(row.getAttribute('aria-label'), 'User, speaking');
    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: false });
    assert.equal(row.getAttribute('aria-label'), 'User');
});

test('local speaking state is exposed on the local row accessible name', () => {
    const { vm, window } = bootVoice();
    const row = window.document.querySelector('[data-voice-user="local"]');
    assert.ok(row, 'local participant row exists');
    assert.equal(row.getAttribute('aria-label'), 'You', 'initial label');
    vm.isSpeaking = true;
    vm._updateLocalSpeakingUI(0.5);
    assert.equal(row.getAttribute('aria-label'), 'You, speaking');
    assert.equal(row.classList.contains('speaking'), true, 'speaking class on');
    vm.isSpeaking = false;
    vm._updateLocalSpeakingUI();
    assert.equal(row.getAttribute('aria-label'), 'You', 'label restored');
    assert.equal(row.classList.contains('speaking'), false, 'speaking class off');
});
