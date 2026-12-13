// Regression: the acoustic-defense settings toggle seeded itself ON for a
// user who had never saved the preference, while every fresh voice session
// captures with it OFF. setupVoiceSettings() read the key with no fallback
// (`readStorage('plexichat-acoustic-defense') !== 'false'`), so a missing
// key (readStorage returns null) compared true and clobbered the shipped
// unchecked switch. Voice capture instead treats the unset preference as
// disabled (`readStorage(..., 'false') === 'true'` in the constraint
// builder), so the toggle named "enabled" while fresh sessions ran with
// acoustic defense off. Noise suppression and echo cancellation really do
// default on in both places; acoustic defense is opt-in, so its settings
// seed must use the same === 'true' reading as capture.
// Scalar assertions only -- no happy-dom DOM deep-diff.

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

function renderToggles(saved = {}) {
  localStorage.clear();
  for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  document.body.innerHTML = `
    <input type="checkbox" id="voice-noise-suppression" checked />
    <input type="checkbox" id="voice-echo-cancellation" checked />
    <input type="checkbox" id="voice-acoustic-defense" />
  `;
  setupVoiceSettings();
}

test('an unsaved acoustic-defense preference seeds the toggle off, matching capture', () => {
  renderToggles();

  assert.equal(document.getElementById('voice-acoustic-defense').checked, false,
    'unset acoustic-defense showed enabled while fresh sessions capture with it off');
  // The genuinely default-on processing toggles keep their defaults.
  assert.equal(document.getElementById('voice-noise-suppression').checked, true,
    'unset noise suppression no longer defaults on');
  assert.equal(document.getElementById('voice-echo-cancellation').checked, true,
    'unset echo cancellation no longer defaults on');
});

test('a saved acoustic-defense preference seeds the toggle from storage', () => {
  renderToggles({ 'plexichat-acoustic-defense': 'true' });
  assert.equal(document.getElementById('voice-acoustic-defense').checked, true,
    'saved enabled acoustic defense was not shown enabled');

  renderToggles({ 'plexichat-acoustic-defense': 'false' });
  assert.equal(document.getElementById('voice-acoustic-defense').checked, false,
    'saved disabled acoustic defense was not shown disabled');
});
