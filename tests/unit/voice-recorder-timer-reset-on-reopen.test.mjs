// UX regression: the recorder panel is a single reused DOM node. Starting a
// second take reset the accessible duration label but left the *visible*
// timer showing the previous take's elapsed time until the first interval
// tick, so a new recording opened displaying a stale duration (e.g. "0:42")
// that disagreed with its "Recording duration: 0 seconds" name. Scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/chat' });
globalThis.window = win;
globalThis.document = win.document;

const stream = { getTracks: () => [{ stop() {} }] };
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaDevices: { getUserMedia: async () => stream } },
  configurable: true,
});

class FakeMediaRecorder {
  constructor(s) { this.stream = s; this.state = 'inactive'; }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; if (typeof this.onstop === 'function') this.onstop(); }
}
globalThis.MediaRecorder = FakeMediaRecorder;

globalThis.AppState = { currentChannel: { id: 'chan-1' } };
globalThis.PlexiAPI = { uploadVoiceMessage: async () => ({}) };
win.showToast = () => {};
globalThis.showToast = () => {};

const voice = await import('../../src/js/features/voice/index.js');

function fixture() {
  document.body.innerHTML = '';
  const container = document.createElement('div');
  container.id = 'message-input-container';
  document.body.appendChild(container);
  return container;
}

afterEach(async () => {
  await voice._stopVoiceRecording(true);
  document.body.innerHTML = '';
});

test('starting a fresh take resets the visible recorder timer to 0:00', async () => {
  fixture();
  await voice.showVoiceRecorder();
  const timer = document.getElementById('voice-rec-timer');
  assert.ok(timer, 'timer is present');
  assert.equal(timer.textContent, '0:00', 'first take starts at zero');

  // Simulate the previous take having run for a while, then cancel it.
  timer.textContent = '0:42';
  timer.setAttribute('aria-label', 'Recording duration: 0 minutes');
  await voice._stopVoiceRecording(true);

  // The panel is reused on the next take: the visible counter must be reset
  // synchronously, before the first one-second tick, and agree with its name.
  await voice.showVoiceRecorder();
  assert.equal(
    timer.textContent,
    '0:00',
    'stale duration from the previous take is cleared when a new take starts',
  );
  assert.equal(
    timer.getAttribute('aria-label'),
    'Recording duration: 0 seconds',
    'accessible duration label is reset to zero too',
  );
});
