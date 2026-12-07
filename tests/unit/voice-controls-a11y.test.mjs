// A11Y regression for voice/video call controls: icon-only toggles must expose
// an accessible name and a pressed state, and connection quality must not be
// conveyed by colour alone. Assertions read attributes/scalars only -- no
// happy-dom DOM deep diffs.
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
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();
    return { vm, window };
}

function name(button) {
    assert.ok(button, 'button exists');
    return button.getAttribute('aria-label') || button.getAttribute('title') || '';
}

test('voice toggle buttons expose an accessible name and initial aria-pressed', () => {
    const { window } = bootVoice();
    for (const id of ['voice-ptt-btn', 'voice-video-btn', 'voice-screen-btn']) {
        const button = window.document.getElementById(id);
        assert.equal(name(button).length > 0, true, `${id} has a name`);
        assert.equal(button.getAttribute('aria-pressed'), 'false', `${id} exposes pressed=false`);
    }
});

test('fullscreen and hang-up icon-only buttons keep an accessible name', () => {
    const { window } = bootVoice();
    for (const id of ['voice-fullscreen-btn', 'voice-disconnect-btn']) {
        assert.equal(name(window.document.getElementById(id)).length > 0, true,
            `${id} has a name`);
    }
});

test('pressed state tracks the active state for ptt/video/screen', () => {
    const { vm, window } = bootVoice();
    vm._pttMode = true;
    vm.isVideoEnabled = true;
    vm.isScreenSharing = true;
    vm._updateVoiceUI();
    assert.equal(window.document.getElementById('voice-ptt-btn').getAttribute('aria-pressed'), 'true');
    assert.equal(window.document.getElementById('voice-video-btn').getAttribute('aria-pressed'), 'true');
    assert.equal(window.document.getElementById('voice-screen-btn').getAttribute('aria-pressed'), 'true');

    vm._pttMode = false;
    vm.isVideoEnabled = false;
    vm.isScreenSharing = false;
    vm._updateVoiceUI();
    assert.equal(window.document.getElementById('voice-ptt-btn').getAttribute('aria-pressed'), 'false');
    assert.equal(window.document.getElementById('voice-video-btn').getAttribute('aria-pressed'), 'false');
    assert.equal(window.document.getElementById('voice-screen-btn').getAttribute('aria-pressed'), 'false');
});

test('connection quality dots carry a text alternative, not colour alone', () => {
    const { window } = bootVoice();
    const dots = [...window.document.querySelectorAll('.voice-quality-dot')];
    assert.equal(dots.length >= 1, true, 'quality dots rendered');
    for (const dot of dots) {
        assert.equal(dot.getAttribute('role'), 'img');
        assert.equal((dot.getAttribute('aria-label') || '').includes('Connection quality:'), true);
        assert.equal((dot.getAttribute('title') || '').includes('Connection quality:'), true);
    }
});

test('quality updates keep the text alternative in sync', () => {
    const { vm, window } = bootVoice();
    vm.remoteStreams.set('42', {});
    vm._updateVoiceParticipants();
    const dot = window.document.querySelector('[data-voice-user="42"] .voice-quality-dot');
    assert.ok(dot, 'remote quality dot exists');
    vm._connectionQuality.set('42', { rtt: 200, packetLoss: 10, jitter: 0 });
    vm._updateParticipantQuality('42');
    assert.equal(dot.getAttribute('aria-label'), 'Connection quality: Poor');
    assert.equal(dot.getAttribute('title'), 'Connection quality: Poor');
    vm._connectionQuality.set('42', { rtt: 20, packetLoss: 0, jitter: 0 });
    vm._updateParticipantQuality('42');
    assert.equal(dot.getAttribute('aria-label'), 'Connection quality: Good');
});
