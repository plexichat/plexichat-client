// WCAG 2.1.1 / 4.1.2 regression: every action row in the voice participant
// context menu must be a focusable menuitem with an accessible name. Mute and
// View Profile already were; "Adjust Volume" was a plain div with no role, no
// tabindex and no explicit name, so keyboard and screen-reader users could not
// identify or directly focus it. Scalar/attribute assertions only -- no
// happy-dom DOM deep diffs.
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
    window.AppState = { currentUser: { id: '7', username: 'You' }, ws: null, channels: {} };
    const userPanel = window.document.createElement('div');
    userPanel.className = 'user-panel';
    window.document.body.appendChild(userPanel);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    vm.remoteStreams.set('peer-1', {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();
    vm._showParticipantContextMenu({ clientX: 10, clientY: 20, preventDefault() {} }, 'peer-1');
    const menu = window.document.getElementById('voice-context-menu');
    assert.ok(menu, 'participant context menu opened');
    return { vm, window, menu };
}

const nameOf = (el) => el.getAttribute('aria-label') || el.textContent.trim() || '';

test('every participant action row is a focusable, named menuitem', () => {
    const { menu } = bootVoice();
    const items = [...menu.querySelectorAll('.voice-context-menu-item')];
    assert.equal(items.length, 3, 'mute, volume and profile rows');
    for (const item of items) {
        assert.equal(item.getAttribute('role'), 'menuitem', `${item.dataset.action} row role`);
        assert.equal(item.getAttribute('tabindex'), '0', `${item.dataset.action} row is focusable`);
        assert.equal(nameOf(item).length > 0, true, `${item.dataset.action} row has a name`);
    }
});

test('the volume action row is named for its participant and keeps a named slider', () => {
    const { menu } = bootVoice();
    const volume = menu.querySelector('.voice-context-menu-item[data-action="volume"]');
    assert.ok(volume, 'volume action row exists');
    assert.equal(volume.getAttribute('role'), 'menuitem');
    assert.equal(volume.getAttribute('tabindex'), '0');
    assert.equal((volume.getAttribute('aria-label') || '').includes('@User'), true,
        'volume row names the peer like the mute row does');
    const slider = volume.querySelector('.voice-volume-slider');
    assert.ok(slider, 'volume slider mounted');
    assert.equal((slider.getAttribute('aria-label') || '').length > 0, true,
        'slider keeps its own accessible name');
});

test('quality and speaking state remain non-colour cues', () => {
    const { vm, window } = bootVoice();
    const row = window.document.querySelector('[data-voice-user="peer-1"]');
    assert.ok(row, 'remote row exists');
    const dot = row.querySelector('.voice-quality-dot');
    assert.equal(dot.getAttribute('role'), 'img', 'quality dot is not colour-only');
    assert.equal((dot.getAttribute('aria-label') || '').includes('Connection quality:'), true);
    vm.handleSpeakingUpdate({ user_id: 'peer-1', speaking: true });
    assert.equal(row.getAttribute('aria-label'), 'User, speaking', 'speaking is in the name');
});
