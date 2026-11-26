import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSource } from './support/voice-source.mjs';
import { Window } from 'happy-dom';

// Joining a voice channel is asynchronous: the client fetches an ICE config and
// then waits on the microphone permission prompt before it updates any UI. The
// panel used to stay hidden (and the channel item unmarked) for that whole
// window, so a click produced no visible feedback until the join finished.
// A join must now surface an immediate, clearly-labelled "Joining..." state.

const source = voiceSource();

function bootVoice() {
  const window = new Window({ url: 'https://chat.example.com' });
  window.eval(source);
  window.isSecureContext = true;
  window.showToast = () => {};
  // A promise that never settles: lets us observe the UI mid-join, while the
  // async ICE fetch / mic acquisition is still pending.
  window.navigator.mediaDevices = { getUserMedia: () => new Promise(() => {}) };
  window.AppState = {
    ws: { readyState: 1, send: () => {} },
    currentUser: { id: '7' },
    channels: {},
    currentServer: null,
  };
  // The voice panel is inserted next to the user panel, which every real page
  // has. Give happy-dom the same mount point.
  window.document.body.innerHTML = '<div class="user-panel"></div>';
  const vm = window.VoiceManager;
  vm.init();
  return { vm, window };
}

test('join exposes a visible joining state while media acquisition is pending', async () => {
  const { vm, window } = bootVoice();

  // Deliberately not awaited: getUserMedia never resolves.
  void vm.joinChannel('99');
  // Let joinChannel run up to the getUserMedia await (the inner ICE fetch call
  // throws synchronously here because fetchIceConfig is not stubbed, and is
  // caught by its own try/catch -- no real suspension there).
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(vm._joinInProgress, true, 'no in-progress join state was recorded');
  assert.equal(vm._joiningChannelId, '99', 'the joining channel was not recorded');

  const status = window.document.getElementById('voice-connection-status');
  assert.equal(status.textContent, 'Joining...', 'no visible joining label was shown');
  assert.equal(status.classList.contains('joining'), true, 'status lacks the joining state class');

  const panel = window.document.getElementById('voice-panel');
  assert.equal(panel.classList.contains('hidden'), false, 'voice panel stayed hidden during join');
});
