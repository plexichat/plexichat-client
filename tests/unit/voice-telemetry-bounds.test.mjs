import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// Quality and speaking frames are server telemetry. Non-numeric, negative or
// huge values used to be stored raw or written into an inline width style;
// they are now clamped and the peer ids are length-bounded.

function bootVoice() {
    const window = new Window();
    window.eval(voiceSource());
    window.AppState = { currentUser: { id: '7' }, ws: null };
    const vm = window.VoiceManager;
    vm.currentChannelId = 5;
    window.document.body.innerHTML =
        '<div data-voice-user="11"><div class="voice-volume-fill"></div></div>';
    return { vm, window };
}

test('quality numbers are clamped to their real ranges', () => {
    const { vm } = bootVoice();
    vm.handleQualityUpdate({
        peer_id: '11',
        rtt: 'garbage',
        packet_loss: 1e9,
        jitter: -50,
    });
    const q = vm._connectionQuality.get('11');
    assert.equal(q.rtt, 0, 'non-numeric rtt was stored');
    assert.equal(q.packetLoss, 100, 'packet loss was not capped');
    assert.equal(q.jitter, 0, 'negative jitter was not clamped');
});

test('a non-string or oversized peer id is ignored', () => {
    const { vm } = bootVoice();
    vm.handleQualityUpdate({ peer_id: { x: 1 }, rtt: 1 });
    vm.handleQualityUpdate({ peer_id: 'z'.repeat(200), rtt: 1 });
    assert.equal(vm._connectionQuality.size, 0);
});

test('speaking volume cannot inject CSS or non-finite widths', () => {
    const { vm, window } = bootVoice();
    vm.handleSpeakingUpdate({ user_id: '11', speaking: true, volume: 1e9 });
    let fill = window.document.querySelector('.voice-volume-fill');
    assert.equal(fill.style.width, '100%');

    vm.handleSpeakingUpdate({ user_id: '11', speaking: true, volume: '1)" onmouseover="alert(1)' });
    fill = window.document.querySelector('.voice-volume-fill');
    assert.ok(!/onmouseover|javascript:/.test(fill.getAttribute('style') || ''));
});

test('ordinary speaking frames still work', () => {
    const { vm, window } = bootVoice();
    vm.handleSpeakingUpdate({ user_id: '11', speaking: true, volume: 0.5 });
    const el = window.document.querySelector('[data-voice-user="11"]');
    assert.ok(el.classList.contains('speaking'));
    assert.equal(el.querySelector('.voice-volume-fill').style.width, '50%');
});
