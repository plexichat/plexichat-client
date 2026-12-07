// WCAG 1.3.1 / 3.3.2 / 4.1.2 regression: the 2FA code field in src/index.html
// renders an inline validation message (#twofa-error) but the control did not
// reference it with aria-describedby, so assistive tech could not connect the
// error text to the field. Scalar/attribute source assertions only -- no
// happy-dom DOM instantiation or deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/index.html', import.meta.url), 'utf8');

function twofaCodeInput(src) {
  const m = src.match(/<input\b[^>]*\bid="twofa-code"[^>]*>/i);
  return m ? m[0] : '';
}

const input = twofaCodeInput(SRC);

test('2FA code input is present in src/index.html', () => {
  assert.ok(input, 'expected #twofa-code input in src/index.html');
});

test('2FA code input keeps its existing field contract', () => {
  assert.match(input, /type="text"/, 'field must remain a text input');
  assert.match(input, /\brequired(?=\s|>)/i, 'field must remain natively required');
  assert.doesNotMatch(input, /\bmaxlength\s*=/i,
    'no maxlength cap: a displayed XXXX-XXXX backup code is 9 characters');
  assert.match(input, /autocomplete="one-time-code"/, 'autocomplete token must be preserved');
  assert.match(input, /name="code"/, 'name must be preserved');
  assert.match(SRC, /<label\b[^>]*\bfor="twofa-code"/, 'label association must be preserved');
});

test('2FA code input references its inline error text with aria-describedby', () => {
  const attr = input.match(/aria-describedby\s*=\s*"([^"]*)"/i);
  assert.ok(attr, '#twofa-code must carry an aria-describedby attribute');
  const tokens = attr[1].split(/\s+/).filter(Boolean);
  assert.equal(tokens.includes('twofa-error'), true,
    'aria-describedby must reference the inline #twofa-error message');
  assert.match(SRC, /<div\b[^>]*\bid="twofa-error"/, 'the referenced inline error element must exist');
});

test('only the minimal association was added', () => {
  assert.equal((input.match(/aria-describedby\s*=/gi) || []).length, 1,
    'exactly one aria-describedby attribute must be present');
  assert.equal((input.match(/id="twofa-code"/gi) || []).length, 1,
    'exactly one id must be present');
});
