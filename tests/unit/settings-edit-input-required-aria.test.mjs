// WCAG 3.3.2 / 4.1.2 regression: the Settings "Edit" dialog's shared value
// field (#edit-input) is natively `required` in every flow (username, email,
// password, 2FA password) but did not expose that requiredness to assistive
// technology with aria-required="true". Scalar source/attribute assertions
// only -- no happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

function editInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"edit-input"[^>]*>/i);
  return m ? m[0] : '';
}

test('Settings Edit dialog value input is present in src/settings.html', () => {
  assert.ok(editInput(SRC), 'expected #edit-input input in settings.html');
});

test('Settings Edit dialog value field keeps its native required attribute', () => {
  const input = editInput(SRC);
  assert.match(input, /\brequired(?=\s|>)/i, 'field must remain natively required');
});

test('Settings Edit dialog value field exposes requiredness to assistive tech', () => {
  const input = editInput(SRC);
  assert.match(input, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});

test('the aria-required fix preserves the field contract', () => {
  const input = editInput(SRC);
  assert.match(input, /type="text"/, 'field must remain a text input in markup');
  assert.equal((input.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute must be present');
});
