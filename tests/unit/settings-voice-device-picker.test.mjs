// The voice device pickers were rebuilt from enumerateDevices() by replacing
// the select's whole innerHTML. That deleted the "Default device" option the
// page ships with, so a user could never go back to the system default, and a
// saved device id stayed in storage after its device disappeared -- voice then
// requested the stale id with `{ exact }` and the next join failed with
// OverconstrainedError. The picker must keep the default entry and reconcile
// the saved id with the devices that actually exist.
//
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const mediaDevices = {
  async enumerateDevices() { return []; },
};
Object.defineProperty(globalThis.navigator, 'mediaDevices', {
  configurable: true,
  value: mediaDevices,
});

const { setupVoiceSettings } = await import(
  '../../src/js/modules/settings/settings-voice.js'
);

const MIC_1 = { kind: 'audioinput', deviceId: 'mic-1', label: 'Desk Mic' };
const MIC_2 = { kind: 'audioinput', deviceId: 'mic-2', label: 'Headset' };
const SPEAKER_1 = { kind: 'audiooutput', deviceId: 'spk-1', label: 'Speakers' };

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function render(devices, saved = {}) {
  localStorage.clear();
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  mediaDevices.enumerateDevices = async () => devices;
  document.body.innerHTML = `
    <select id="voice-input-device"><option value="">Default device</option></select>
    <select id="voice-output-device"><option value="">Default device</option></select>
  `;
  setupVoiceSettings();
  return settle();
}

test('the Default device entry survives enumeration and is selected when nothing is saved', async () => {
  await render([MIC_1, MIC_2, SPEAKER_1]);

  const mic = document.getElementById('voice-input-device');
  assert.equal(mic.options[0].value, '');
  assert.equal(mic.options[0].textContent, 'Default device');
  assert.equal(mic.options.length, 3, 'default plus the two microphones');
  assert.equal(mic.value, '', 'an unsaved picker shows the device voice actually uses');

  const speaker = document.getElementById('voice-output-device');
  assert.equal(speaker.options[0].value, '');
  assert.equal(speaker.options.length, 2, 'default plus the speaker');
  assert.equal(speaker.value, '');
});

test('a saved device that still exists stays selected', async () => {
  await render([MIC_1, MIC_2, SPEAKER_1], { 'plexichat-voice-mic': 'mic-2' });

  assert.equal(document.getElementById('voice-input-device').value, 'mic-2');
  assert.equal(localStorage.getItem('plexichat-voice-mic'), 'mic-2');
});

test('a saved device that disappeared is cleared instead of left as an exact constraint', async () => {
  await render([MIC_1, SPEAKER_1], { 'plexichat-voice-mic': 'unplugged-mic' });

  const mic = document.getElementById('voice-input-device');
  assert.equal(mic.value, '', 'picker falls back to the default device');
  assert.equal(localStorage.getItem('plexichat-voice-mic'), null,
    'stale id is removed so join does not request a missing device');
});

test('an enumeration failure leaves the pickers on the page default', async () => {
  localStorage.clear();
  mediaDevices.enumerateDevices = async () => { throw new Error('denied'); };
  document.body.innerHTML = `
    <select id="voice-input-device"><option value="">Default device</option></select>
    <select id="voice-output-device"><option value="">Default device</option></select>
  `;
  setupVoiceSettings();
  await settle();

  const mic = document.getElementById('voice-input-device');
  assert.equal(mic.options.length, 1);
  assert.equal(mic.value, '');
});
