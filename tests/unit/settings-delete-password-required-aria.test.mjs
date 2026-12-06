// WCAG 3.3.2 / 4.1.2 regression: the Settings "Delete Account" confirmation
// dialog's "Current Password" field (#delete-password) is natively `required`
// but did not expose that requiredness to assistive technology with
// aria-required="true". Scalar source/attribute assertions only -- no
// happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

function deletePasswordInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"delete-password"[^>]*>/i);
  return m ? m[0] : '';
}

test('Delete Account Current Password field is present in src/settings.html', () => {
  assert.ok(deletePasswordInput(SETTINGS), 'expected #delete-password input in settings.html');
});

test('Delete Account Current Password field keeps its native required attribute', () => {
  const el = deletePasswordInput(SETTINGS);
  assert.match(el, /\brequired(?=\s|>)/i, 'field must remain natively required');
});

test('Delete Account Current Password field exposes requiredness to assistive tech', () => {
  const el = deletePasswordInput(SETTINGS);
  assert.match(el, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});

test('the aria-required fix preserves the field contract', () => {
  const el = deletePasswordInput(SETTINGS);
  assert.match(el, /type="password"/, 'field must remain a password input in markup');
  assert.match(el, /\bautocomplete\s*=\s*"current-password"/i,
    'the existing current-password autocomplete must be preserved');
  assert.equal((el.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute must be present');
});
