// A11Y regression: the voice-call video-fullscreen control is a stateful
// toggle (like its PTT / video / screen siblings) and must expose an
// aria-pressed state that follows the real fullscreen element. Assertions read
// attributes/scalars only -- no happy-dom DOM deep diff.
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
    // _setupVoiceUI appends #voice-video-container into .content-area when it
    // exists; supply it so the fullscreen target is attached to the document.
    const contentArea = window.document.createElement('div');
    contentArea.className = 'content-area';
    window.document.body.appendChild(contentArea);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    return { vm, window };
}

function setFullscreenElement(window, element) {
    Object.defineProperty(window.document, 'fullscreenElement', {
        configurable: true,
        get: () => element,
    });
}

test('voice fullscreen toggle exposes an accessible name and initial aria-pressed=false', () => {
    const { window } = bootVoice();
    const btn = window.document.getElementById('voice-fullscreen-btn');
    assert.ok(btn, 'fullscreen button exists');
    assert.equal((btn.getAttribute('aria-label') || '').length > 0, true, 'has accessible name');
    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'exposes pressed=false like its toggle siblings');
});

test('fullscreen toggle pressed state follows the fullscreen element', () => {
    const { window } = bootVoice();
    const btn = window.document.getElementById('voice-fullscreen-btn');
    const container = window.document.getElementById('voice-video-container');

    setFullscreenElement(window, container);
    window.document.dispatchEvent(new window.Event('fullscreenchange'));
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'pressed while fullscreen active');
    assert.equal(btn.getAttribute('aria-label'), 'Exit fullscreen video');
    assert.equal(btn.title, 'Exit fullscreen video');

    setFullscreenElement(window, null);
    window.document.dispatchEvent(new window.Event('fullscreenchange'));
    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'not pressed after exit');
    assert.equal(btn.getAttribute('aria-label'), 'Fullscreen Video');
    assert.equal(btn.title, 'Fullscreen Video');
});
