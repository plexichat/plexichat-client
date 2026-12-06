// WCAG 3.3.2 / 4.1.2 regression: the Login password input in src/index.html is
// natively `required` but does not expose that requiredness to assistive
// technology with aria-required="true". This mirrors the established pattern
// used by the login username field and the other required controls in the
// client. Scalar source/attribute assertions only -- no happy-dom DOM
// instantiation or deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/index.html', import.meta.url), 'utf8');

function fieldInput(src) {
  const m = src.match(/<input\b[^>]*\bid="password"[^>]*>/i);
  return m ? m[0] : '';
}

const input = fieldInput(SRC);

test('Login password input is present in src/index.html', () => {
  assert.ok(input, 'expected #password input in src/index.html');
});

test('Login password field keeps its native required and autocomplete contract', () => {
  assert.match(input, /\btype\s*=\s*"password"/i, 'field must remain a password input');
  assert.match(input, /\brequired(?=\s|>)/i, 'the field must remain natively required');
  assert.match(input, /\bautocomplete\s*=\s*"current-password"/i, 'autocomplete token must be preserved');
});

test('Login password field exposes requiredness to assistive tech', () => {
  assert.match(input, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});

test('the aria-required fix preserves the field contract', () => {
  assert.equal((input.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute must be present');
  assert.match(input, /\bid="password"/i, 'id preserved');
  assert.match(input, /\bname="password"/i, 'name preserved');
});
