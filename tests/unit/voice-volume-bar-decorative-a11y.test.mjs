// The per-participant mic-level bar in the voice strip repaints on every
// speaking/volume frame (`fill.style.width`). It is a decorative meter with no
// text of its own: exposing it to assistive tech either announces an unnamed
// graphic or, if made a live region, floods an announcement on every frame.
// It is marked aria-hidden as a decorative meter at its creation templates and
// kept that way at both width-repaint paths.
//
// Scalar/attribute assertions only - no happy-dom DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

const MEDIA_JS = new URL('../../src/js/voice/media.js', import.meta.url);

class FakePC {
    constructor() { this.signalingState = 'stable'; this.senders = []; }
    addTrack(t) { this.senders.push(t); return {}; }
    getSenders() { return []; }
    close() {}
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
    window.AppState = { currentUser: { id: '7', username: 'me' }, ws: null, channels: {} };
    const panel = window.document.createElement('div');
    panel.className = 'user-panel';
    window.document.body.appendChild(panel);
    window.eval(voiceSource());
    const vm = window.VoiceManager;
    for (let i = 0; i < peerCount; i += 1) vm.remoteStreams.set(`peer-${i}`, {});
    vm.currentChannelId = 'chan-1';
    vm._setupVoiceUI();
    vm._updateVoiceParticipants();
    return { vm, window };
}

test('volume-bar templates mark the meter decorative', () => {
    const js = fs.readFileSync(MEDIA_JS, 'utf8');
    const bars = js.match(/<div class="voice-volume-bar"[^>]*>/g) || [];
    assert.equal(bars.length, 2, 'both participant templates mount a volume bar');
    for (const tag of bars) {
        assert.match(tag, /aria-hidden="true"/, 'volume bar is aria-hidden at creation');
    }
});

test('rendered mic-level bars are hidden from assistive tech', () => {
    const { window } = bootVoice(2);
    const bars = [...window.document.querySelectorAll('.voice-volume-bar')];
    assert.equal(bars.length, 3, 'local + 2 remote bars');
    for (const bar of bars) {
        assert.equal(bar.getAttribute('aria-hidden'), 'true', 'bar is decorative');
        assert.equal(bar.getAttribute('aria-live'), null, 'meter is not a live region');
        assert.equal(bar.getAttribute('role'), null, 'meter is not exposed as a widget');
    }
});

test('repaint paths keep the meter hidden and do not flood a live region', () => {
    const { vm, window } = bootVoice(1);
    // Remote peer repaint via the signalling path.
    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true, volume: 0.5 });
    // Local repaint via the mic-monitoring path.
    vm.isSpeaking = true;
    vm._updateLocalSpeakingUI(0.5);
    const bars = [...window.document.querySelectorAll('.voice-volume-bar')];
    assert.equal(bars.length, 2, 'local + 1 remote bar after repaint');
    for (const bar of bars) {
        assert.equal(bar.getAttribute('aria-hidden'), 'true', 'repaint keeps bar decorative');
        assert.equal(bar.getAttribute('aria-live'), null, 'no live region added on repaint');
        const fill = bar.querySelector('.voice-volume-fill');
        assert.equal(fill.style.width, '50%', 'scalar width still repaints');
    }
});
