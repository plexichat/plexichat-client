// WCAG 3.3.2 / 4.1.2 regression: the 2FA "Code" input in src/index.html is
// natively `required` but did not expose that requiredness to assistive
// technology with aria-required="true". This mirrors the established pattern
// used by the login username/password fields and other required controls in
// this client. Scalar source/attribute assertions only -- no happy-dom DOM
// instantiation or deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/index.html', import.meta.url), 'utf8');

function codeInput(src) {
  const m = src.match(/<input\b[^>]*\bid="twofa-code"[^>]*>/i);
  return m ? m[0] : '';
}

const input = codeInput(SRC);

test('2FA Code input is present in src/index.html', () => {
  assert.ok(input, 'expected #twofa-code input in src/index.html');
});

test('2FA Code field keeps its native required and contract attributes', () => {
  assert.match(input, /\btype\s*=\s*"text"/i, 'field must remain a text input');
  assert.match(input, /\bname\s*=\s*"code"/i, 'name must be preserved');
  assert.match(input, /\brequired(?=\s|>)/i, 'the field must remain natively required');
  assert.doesNotMatch(input, /\bmaxlength\s*=/i,
    'no maxlength cap: a displayed XXXX-XXXX backup code is 9 characters');
  assert.match(input, /\bautocomplete\s*=\s*"one-time-code"/i, 'autocomplete token must be preserved');
});

test('2FA Code field exposes requiredness to assistive tech', () => {
  assert.match(input, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
});

test('the aria-required fix preserves the field contract', () => {
  assert.equal((input.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute must be present');
  assert.match(input, /\bid="twofa-code"/i, 'id preserved');
});
