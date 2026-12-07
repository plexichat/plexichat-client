// UX regression: closing the voice recorder panel stranded focus.
//
// The panel is hidden (not removed) after Send, Cancel and a denied microphone
// request. Opening it moves focus to Cancel, so every close path used to leave
// focus on a control inside a hidden panel -- in a browser that drops focus to
// <body>, costing keyboard and screen-reader users their place in the composer.
// Closing must hand focus back to the voice-message trigger that opened it.
// Scalar/attribute assertions only -- no DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/chat' });
globalThis.window = win;
globalThis.document = win.document;

const stream = { getTracks: () => [{ stop() {} }] };
let micImpl = async () => stream;
Object.defineProperty(globalThis, 'navigator', {
  value: { mediaDevices: { getUserMedia: (...args) => micImpl(...args) } },
  configurable: true,
});

class FakeMediaRecorder {
  constructor(s) { this.stream = s; this.state = 'inactive'; }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    if (typeof this.onstop === 'function') this.onstop();
  }
}
globalThis.MediaRecorder = FakeMediaRecorder;

const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });
globalThis.showToast = win.showToast;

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
  toasts.length = 0;
  micImpl = async () => stream;
});

test('cancelling a recording returns focus to the composer trigger', async () => {
  const { trigger } = fixture();
  await voice.showVoiceRecorder();

  const cancel = document.getElementById('voice-rec-cancel-btn');
  assert.equal(document.activeElement === cancel, true, 'the panel took focus on open');

  await voice._stopVoiceRecording(true);

  const panel = document.getElementById('voice-recorder-panel');
  assert.equal(panel.classList.contains('hidden'), true, 'the panel is hidden after cancel');
  assert.equal(
    document.activeElement === trigger,
    true,
    'focus is returned to the trigger instead of staying on a hidden control',
  );
});

test('a denied microphone request returns focus to the composer trigger', async () => {
  const { trigger } = fixture();
  micImpl = async () => {
    const err = new Error('permission denied');
    err.name = 'NotAllowedError';
    throw err;
  };

  await voice.showVoiceRecorder();

  const panel = document.getElementById('voice-recorder-panel');
  assert.equal(panel.classList.contains('hidden'), true, 'the panel is hidden after denial');
  assert.equal(
    panel.contains(document.activeElement),
    false,
    'focus is not left inside the hidden panel',
  );
  assert.equal(document.activeElement === trigger, true, 'focus returns to the trigger');
  assert.equal(toasts.length, 1, 'the denial is still announced');
  assert.match(toasts[0].message, /Microphone access denied/);
});
