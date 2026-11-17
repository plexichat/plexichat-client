// enumerateDevices() labels and device IDs are browser/environment supplied
// (e.g. a Bluetooth device name) and were interpolated raw into <option>
// value/text. A name containing markup could break out of the attribute and
// inject elements. They must be escaped.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const PAYLOAD = '"><img src=x onerror="window.__pwned=1">';

Object.defineProperty(globalThis.navigator, 'mediaDevices', {
  configurable: true,
  value: {
    async enumerateDevices() {
      return [
        { kind: 'audioinput', deviceId: PAYLOAD, label: PAYLOAD },
        { kind: 'audiooutput', deviceId: PAYLOAD, label: PAYLOAD },
        { kind: 'audioinput', deviceId: 'mic-1', label: 'Normal Mic' },
      ];
    },
  },
});

const { setupVoiceSettings } = await import(
  '../../src/js/modules/settings/settings-voice.js'
);

test('device ids and labels are escaped in the voice selectors', async () => {
  document.body.innerHTML = `
    <select id="voice-input-device"></select>
    <select id="voice-output-device"></select>
  `;
  setupVoiceSettings();
  // let the enumerateDevices() promises resolve
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(window.__pwned, undefined, 'no injected handler may run');
  // happy-dom re-serializes `<`/`>` inside quoted attribute values literally,
  // so assert on the DOM structure rather than on the raw innerHTML string:
  // the escaped quotes keep the payload inside the value attribute.
  assert.equal(document.querySelectorAll('img').length, 0,
    'payload must not become a real element');
  for (const id of ['voice-input-device', 'voice-output-device']) {
    const html = String(document.getElementById(id).innerHTML);
    assert.ok(html.includes('&quot;'), `${id}: quotes escaped`);
  }
  assert.ok(String(document.getElementById('voice-input-device').innerHTML).includes('Normal Mic'),
    'legitimate device label still renders');
});
