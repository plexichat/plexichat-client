// Perf regression: repeated speaking frames must not repaint the participant
// row. VOICE_SPEAKING is relayed for every frame a peer emits (the gateway
// rate-limits it at 200 frames / 10 s per connection) and the local mic tick
// calls the same paint path every 200 ms. _setParticipantSpeaking used to
// toggle the class and rewrite aria-label unconditionally, so an unchanged
// state churned two DOM writes per frame. It now derives the target label
// first and skips the writes when the row already shows that state.
//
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
    const row = (id) => window.document.querySelector(`[data-voice-user="${id}"]`);
    return { vm, window, row };
}

// Count real attribute writes on one row. happy-dom's classList.toggle()
// writes through setAttribute('class'), so this covers both writes the paint
// path performs (class and accessible name).
function countAttributeWrites(el) {
    let writes = 0;
    let desc;
    for (let p = el; p; p = Object.getPrototypeOf(p)) {
        const d = Object.getOwnPropertyDescriptor(p, 'setAttribute');
        if (typeof d?.value === 'function') { desc = d; break; }
    }
    assert.ok(desc, 'setAttribute found');
    Object.defineProperty(el, 'setAttribute', {
        configurable: true,
        value(name, value) {
            if (name !== 'style') writes += 1;
            return desc.value.call(this, name, value);
        },
    });
    return () => writes;
}

test('repeated identical speaking frames repaint the row once', () => {
    const { vm, row } = bootVoice();
    const el = row('peer-0');
    assert.ok(el, 'remote participant row exists');
    const writes = countAttributeWrites(el);

    for (let i = 0; i < 50; i += 1) {
        vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    }

    // First frame paints class + aria-label; the 49 unchanged frames write
    // nothing. The old unconditional repaint wrote twice per frame (100).
    assert.equal(writes(), 2, `wrote ${writes()} attributes for 50 identical frames`);
    assert.equal(el.classList.contains('speaking'), true);
    assert.equal(el.getAttribute('aria-label'), 'User, speaking');
});

test('a speaking edge repaints exactly once and then settles', () => {
    const { vm, row } = bootVoice();
    const el = row('peer-0');
    const writes = countAttributeWrites(el);

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    assert.equal(writes(), 2);
    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    assert.equal(writes(), 2, 'no write without an edge');

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: false });
    assert.equal(writes(), 4, 'stop edge paints once');
    assert.equal(el.classList.contains('speaking'), false);
    assert.equal(el.getAttribute('aria-label'), 'User');

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: false });
    assert.equal(writes(), 4, 'repeated stop frames write nothing');
});

test('the local mic tick does not repaint an unchanged speaking state', () => {
    const { vm, row } = bootVoice();
    const el = row('local');
    assert.ok(el, 'local participant row exists');
    const writes = countAttributeWrites(el);

    vm.isSpeaking = true;
    vm._updateLocalSpeakingUI(0.2);
    assert.equal(writes(), 2, 'first tick paints class + aria-label');

    for (let i = 0; i < 20; i += 1) vm._updateLocalSpeakingUI(0.2);
    assert.equal(writes(), 2, 'the 200 ms tick must not rewrite an unchanged state');

    vm.isSpeaking = false;
    vm._updateLocalSpeakingUI();
    assert.equal(writes(), 4, 'the stop edge still paints');
    assert.equal(el.getAttribute('aria-label'), 'You');
});

test('an externally cleared cue forces a repaint', () => {
    const { vm, row } = bootVoice();
    const el = row('peer-0');

    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    // A rebuilt/cleared surface drops the painted name behind the memo's back.
    el.setAttribute('aria-label', 'User');

    const writes = countAttributeWrites(el);
    vm.handleSpeakingUpdate({ user_id: 'peer-0', speaking: true });
    assert.equal(writes(), 2, 'a cleared node cannot reuse the memoized state');
    assert.equal(el.getAttribute('aria-label'), 'User, speaking');
});
