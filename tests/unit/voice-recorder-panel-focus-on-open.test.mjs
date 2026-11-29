// A11Y regression: the voice recorder panel is opened by clicking the
// voice-message button in the composer, but the panel is appended to the
// composer container and focus was left on the trigger. Keyboard users could
// not reach Cancel/Send without a long Tab tour back through the composer.
// The panel now moves focus to Cancel on open. Scalar/attribute assertions
// only -- no DOM deep-diff.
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

win.showToast = () => {};
globalThis.showToast = () => {};

const voice = await import('../../src/js/features/voice/index.js');

function fixture() {
  document.body.innerHTML = '';
  const container = document.createElement('div');
  container.id = 'message-input-container';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.id = 'voice-msg-btn';
  trigger.textContent = 'Record voice';
  container.appendChild(trigger);
  document.body.appendChild(container);
  trigger.focus();
  return { trigger, container };
}

afterEach(async () => {
  await voice._stopVoiceRecording(true);
  document.body.innerHTML = '';
});

test('click-opened voice recorder panel moves focus into the panel', async () => {
  const { trigger } = fixture();
  assert.equal(document.activeElement === trigger, true, 'trigger focused before open');

  await voice.showVoiceRecorder();

  const panel = document.getElementById('voice-recorder-panel');
  assert.ok(panel, 'recorder panel mounted');
  assert.equal(panel.classList.contains('hidden'), false, 'recorder panel visible after open');
  assert.equal(panel.contains(document.activeElement), true, 'focus is inside the recorder panel');
  assert.equal(
    document.activeElement === panel.querySelector('#voice-rec-cancel-btn'),
    true,
    'focus lands on the Cancel control so the panel is operable/dismissable',
  );
});
