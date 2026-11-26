// Regression: toggling Push to Talk OFF left the PTT control visually `.active`
// and with aria-pressed="true", because togglePttMode() only re-ran
// _updateVoiceUI() on the enable branch. The visible toggle and its pressed
// state must both clear when PTT is disabled. Scalar/class assertions only.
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
    return { vm, window };
}

test('PTT toggle keeps aria-pressed in sync with the pressed visual state', () => {
    const { vm, window } = bootVoice();
    const btn = window.document.getElementById('voice-ptt-btn');
    assert.ok(btn, 'PTT button exists');
    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'initial unpressed');
    assert.equal(btn.classList.contains('active'), false, 'initially not active');

    vm.togglePttMode(); // enable
    assert.equal(vm._pttMode, true);
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'pressed on enable');
    assert.equal(btn.classList.contains('active'), true, 'active on enable');

    vm.togglePttMode(); // disable
    assert.equal(vm._pttMode, false);
    assert.equal(btn.getAttribute('aria-pressed'), 'false',
        'aria-pressed clears when PTT is toggled off');
    assert.equal(btn.classList.contains('active'), false,
        'pressed visual state clears when PTT is toggled off');
});
