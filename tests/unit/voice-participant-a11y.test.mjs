// Usability/a11y regression: the voice participant strip must expose list
// semantics and give every participant icon/row an accessible name.
//
// The strip is the only place a user can see who is in the voice call. It was
// rendered as a plain <div> of anonymous rows: the container had no list role
// or label, each row had no role, and the coloured avatar circles carried no
// accessible name (nor were they hidden from assistive tech). Screen readers
// announced a meaningless group with no way to tell participants apart.
//
// These assertions are deliberately scalar (role names, label strings,
// aria-hidden flags) so they never deep-diff a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

class FakePC {
    constructor() {
        this.signalingState = 'stable';
        this.senders = [];
        this.closed = false;
    }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    close() { this.closed = true; }
    setConfiguration() {}
    async createOffer() { return { type: 'offer', sdp: 'x' }; }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    addIceCandidate() {}
}

function bootVoice(peerCount) {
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
    for (let i = 0; i < peerCount; i += 1) vm.remoteStreams.set(`peer-${i}`, {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();

    const container = window.document.getElementById('voice-participants');
    assert.ok(container, 'voice participant container exists');
    return { vm, window, container };
}

test('participant strip is an accessible list with a label', () => {
    const { container } = bootVoice(2);
    assert.equal(container.getAttribute('role'), 'list');
    const label = container.getAttribute('aria-label') || '';
    assert.equal(label.length > 0, true, 'container has a non-empty aria-label');
});

test('each participant row is a labelled list item', () => {
    const { container } = bootVoice(2);
    const rows = [...container.querySelectorAll('.voice-participant')];
    assert.equal(rows.length, 3, 'local + 2 remote rows');
    for (const row of rows) {
        assert.equal(row.getAttribute('role'), 'listitem');
        const rowLabel = row.getAttribute('aria-label') || '';
        assert.equal(rowLabel.length > 0, true, 'row has a non-empty aria-label');
    }
});

test('participant avatar icons have accessible names (or are hidden)', () => {
    const { container } = bootVoice(2);
    const avatars = [...container.querySelectorAll('.voice-participant-avatar')];
    assert.equal(avatars.length, 3, 'one avatar per participant');
    for (const avatar of avatars) {
        const name = avatar.getAttribute('aria-label') || '';
        const hidden = avatar.getAttribute('aria-hidden') === 'true';
        // Each avatar must either be named or be explicitly decorative, not
        // silently exposed as an unlabelled graphic.
        assert.equal(name.length > 0 || hidden, true,
            'avatar is named or aria-hidden');
    }
});
