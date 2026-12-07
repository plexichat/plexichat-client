// WCAG 3.3.2 / 4.1.2 regression: the Login username control is natively `required`
// but did not expose that requiredness to assistive technology with
// aria-required="true". This mirrors the established pattern used by the
// other required fields in this client. Scalar source/attribute assertions
// only -- no happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/index.html', import.meta.url), 'utf8');

function fieldInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"username"[^>]*>/i);
  return m ? m[0] : '';
}

test('Login username input is present in src/index.html', () => {
  assert.ok(fieldInput(SRC), 'expected #username input in src/index.html');
});

test('Login username field keeps its native required attribute', () => {
  const input = fieldInput(SRC);
  assert.match(input, /\brequired(?=\s|>)/i,
    'the field must remain natively required');
});

test('Login username field exposes requiredness to assistive tech', () => {
  const input = fieldInput(SRC);
  assert.match(input, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});

test('the aria-required fix preserves the field contract', () => {
  const input = fieldInput(SRC);
  assert.match(input, /type="text"/, 'field must remain a text input');
  assert.match(input, /autocomplete="username"/, 'autocomplete token must be preserved');
  assert.equal((input.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute must be present');
});
