// Regression: per-session audio-processing preferences were captured once
// and never re-read for a fresh session, the same shape as the earlier
// _outputDeviceId bug. setNoiseSuppression/setEchoCancellation replaced
// _getAudioConstraints with a closure capturing the toggled value (and
// dropping the acousticDefense constraint the base builder emits), and
// _acousticDefenseEnabled was seeded only in init(). _cleanup() restored
// neither, so in a long-lived tab a second session kept the first
// session's captured noise/echo settings and acoustic-defense flag even
// when the saved preference had since changed without this tab's toggles
// firing -- another tab changed it -- while storage and the settings
// toggles named the new value. The fresh session then captured with the
// old processing (or none of the acoustic-defense constraint at all).
//
// The setters now persist through storage and the base constraint builder
// reads the saved preferences fresh on every capture, and _cleanup()
// re-seeds _acousticDefenseEnabled from storage alongside the other
// per-session state (mirroring init()), so each fresh session honours the
// current saved preference. Scalar assertions only -- no DOM deep diffs.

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
    window.showToast = () => {};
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
    vm._setupVoiceUI();
    return { vm, window };
}

// The voice-source harness stubs storage to no-ops; swap in a mutable
// store this test can change between sessions, i.e. a write that does not
// come through this tab's own toggles (another tab editing settings).
function installStorage(h) {
    const store = new Map();
    h.window.readStorage = (key, fallback = null) =>
        (store.has(key) ? store.get(key) : fallback);
    h.window.writeStorage = (key, value) => { store.set(key, String(value)); };
    return store;
}

test('a fresh session re-reads noise suppression saved since the last session', () => {
    const h = bootVoice();
    const store = installStorage(h);
    store.set('plexichat-noise-suppression', 'true');
    store.set('plexichat-echo-cancellation', 'true');
    store.set('plexichat-acoustic-defense', 'true');
    h.vm.setAcousticDefenseEnabled(true);

    // First session: this tab's toggle turns noise suppression off.
    h.vm.setNoiseSuppression(false);
    assert.equal(h.vm._getAudioConstraints().noiseSuppression, false,
        'first session did not apply the toggled noise suppression');
    assert.equal(h.vm._getAudioConstraints().acousticDefense, true,
        'noise toggle dropped the acousticDefense constraint');

    // Leave; the saved preference changes outside this tab (other tab).
    h.vm._cleanup();
    store.set('plexichat-noise-suppression', 'true');

    assert.equal(h.vm._getAudioConstraints().noiseSuppression, true,
        'fresh session reused the captured noise suppression instead of the saved preference');
});

test('a fresh session re-reads echo cancellation saved since the last session', () => {
    const h = bootVoice();
    const store = installStorage(h);
    store.set('plexichat-noise-suppression', 'true');
    store.set('plexichat-echo-cancellation', 'true');

    h.vm.setEchoCancellation(false);
    assert.equal(h.vm._getAudioConstraints().echoCancellation, false,
        'first session did not apply the toggled echo cancellation');

    h.vm._cleanup();
    store.set('plexichat-echo-cancellation', 'true');

    assert.equal(h.vm._getAudioConstraints().echoCancellation, true,
        'fresh session reused the captured echo cancellation instead of the saved preference');
});

test('a fresh session re-seeds acoustic defense from the saved preference', () => {
    const h = bootVoice();
    const store = installStorage(h);
    store.set('plexichat-acoustic-defense', 'false');

    // First session enables acoustic defense through this tab's toggle.
    h.vm.setAcousticDefenseEnabled(true);
    assert.equal(h.vm._acousticDefenseEnabled, true,
        'first session did not enable acoustic defense');

    // Another tab disables it, then the session ends. Cleanup must
    // re-seed the cached flag (as init() does) so speaking detection
    // for the next session agrees with storage.
    store.set('plexichat-acoustic-defense', 'false');
    h.vm._cleanup();

    assert.equal(h.vm._acousticDefenseEnabled, false,
        'cleanup left the previous session acoustic-defense flag cached');
    assert.equal(h.vm._getAudioConstraints().acousticDefense, false,
        'fresh session constraints kept the previous acoustic-defense value');

    // The saved preference changes again after cleanup (other tab):
    // the next capture reads it fresh rather than the cached flag.
    store.set('plexichat-acoustic-defense', 'true');
    assert.equal(h.vm._getAudioConstraints().acousticDefense, true,
        'fresh session constraints ignored the saved acoustic-defense preference');
});
