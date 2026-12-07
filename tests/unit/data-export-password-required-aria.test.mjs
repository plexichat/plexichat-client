// WCAG 3.3.2 / 4.1.2 regression: the Settings -> Data Export "Current
// Password" field is mandatory (native `required` plus a visible helper
// placeholder, "Confirm your password to continue") but did not expose that
// requiredness to assistive technology with aria-required="true". Scalar
// source/attribute assertions only -- no happy-dom DOM instantiation or
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

function passwordInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"data-export-password"[^>]*>/i);
  return m ? m[0] : '';
}

test('Data Export Current Password field keeps its native required attribute', () => {
  const el = passwordInput(SETTINGS);
  assert.ok(el, 'expected #data-export-password input in settings.html');
  assert.match(el, /\brequired(?=\s|>)/i, 'field must remain natively required');
});

test('Data Export Current Password field exposes requiredness to assistive tech', () => {
  const el = passwordInput(SETTINGS);
  assert.match(el, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
  assert.match(el, /\bautocomplete\s*=\s*"current-password"/i,
    'the existing current-password autocomplete must be preserved');
});
