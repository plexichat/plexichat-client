// A11Y regression: the screen-share video surface in a voice call must carry
// an accessible name. Its sibling surfaces are named ("Your camera preview",
// "Remote video", "Remote voice audio"); the shared-screen <video> was an
// anonymous media element, so assistive tech announced only "video".
// Assertions read attributes/scalars only -- no happy-dom DOM deep diffs.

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
    const contentArea = window.document.createElement('div');
    contentArea.className = 'content-area';
    window.document.body.appendChild(contentArea);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    return { vm, window };
}

test('screen-share video surface exposes an accessible name', () => {
    const { vm, window } = bootVoice();
    vm._showScreenShare(new window.MediaStream());
    const video = window.document.getElementById('voice-screen-share');
    assert.ok(video, 'screen-share video created');
    const label = video.getAttribute('aria-label') || '';
    assert.equal(label.length > 0, true, 'video has a non-empty aria-label');
    assert.equal(/screen/i.test(label), true, 'label identifies the screen-share surface');
});

test('re-showing the screen share keeps the accessible name and one node', () => {
    const { vm, window } = bootVoice();
    vm._showScreenShare(new window.MediaStream());
    vm._showScreenShare(new window.MediaStream());
    const videos = [...window.document.querySelectorAll('#voice-screen-share')];
    assert.equal(videos.length, 1, 'one screen-share video');
    const label = videos[0].getAttribute('aria-label') || '';
    assert.equal(label.length > 0, true, 'label survives a repeat show');
});
