// A11Y regression (WCAG 4.1.3 Status Messages): #voice-connection-status is a
// polite live region. While a voice join is pending (ICE fetch, microphone
// prompt), every voice event that repaints the panel -- mute/deafen/PTT
// toggles, participant refreshes -- rewrote the identical "Joining..." label,
// which replaces the live region's text node and re-announces it. The paint
// must be a no-op unless the copy actually changes. Scalar assertions only
// (text and text-node identity); no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { voiceSource } from './support/voice-source.mjs';

const source = voiceSource();

function bootVoice() {
  const window = new Window({ url: 'https://chat.example.com' });
  window.eval(source);
  window.isSecureContext = true;
  window.showToast = () => {};
  // Never settles: keeps the join pending so the joining label is on screen.
  window.navigator.mediaDevices = { getUserMedia: () => new Promise(() => {}) };
  window.AppState = {
    ws: { readyState: 1, send: () => {} },
    currentUser: { id: '7' },
    channels: {},
    currentServer: null,
  };
  window.document.body.innerHTML = '<div class="user-panel"></div>';
  const vm = window.VoiceManager;
  vm.init();
  return { vm, window };
}

test('repeated repaints during a pending join keep the polite status text node', async () => {
  const { vm, window } = bootVoice();

  void vm.joinChannel('99');
  await Promise.resolve();
  await Promise.resolve();

  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Joining...', 'joining label is on screen');
  assert.equal(status.className, 'voice-status joining');
  const painted = status.firstChild;

  // Any voice event repaints the panel while the join is still in flight.
  vm._updateVoiceUI();
  vm._updateVoiceUI();

  assert.equal(status.textContent, 'Joining...');
  assert.equal(
    status.firstChild === painted,
    true,
    'unchanged joining copy must not replace the live-region text node',
  );
  assert.equal(status.className, 'voice-status joining');
});
