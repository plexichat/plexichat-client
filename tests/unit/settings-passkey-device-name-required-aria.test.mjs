// WCAG 3.3.2 / 4.1.2 regression: the Settings > Security > Passkeys
// "Device Name" field (#passkey-device-name) is natively `required` but did
// not expose that requiredness to assistive technology with
// aria-required="true". Scalar source/attribute assertions only -- no
// happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

function deviceNameInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"passkey-device-name"[^>]*>/i);
  return m ? m[0] : '';
}

test('Passkeys Device Name field is present in src/settings.html', () => {
  assert.ok(deviceNameInput(SETTINGS), 'expected #passkey-device-name input in settings.html');
});

test('Passkeys Device Name field keeps its native required attribute', () => {
  const el = deviceNameInput(SETTINGS);
  assert.match(el, /\brequired(?=\s|>|\/)/i, 'field must remain natively required');
});

test('Passkeys Device Name field exposes requiredness to assistive tech', () => {
  const el = deviceNameInput(SETTINGS);
  assert.match(el, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});

test('the aria-required fix preserves the field contract', () => {
  const el = deviceNameInput(SETTINGS);
  assert.match(el, /type="text"/, 'field must remain a text input in markup');
  assert.match(el, /placeholder="e\.g\., My MacBook, iPhone, YubiKey"/,
    'the existing example placeholder must be preserved');
  assert.equal((el.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute must be present');
});
