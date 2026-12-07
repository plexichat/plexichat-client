// WCAG 3.3.2 / 4.1.2 regression: every form control in src/index.html that
// declares aria-required="true" must also be natively `required`. The
// conditional "Access Token" field announced requiredness to assistive tech
// (and shows a "Required by this server" hint) but had no native `required`,
// so the browser performed no validation -- a state mismatch. When shown, the
// server genuinely requires the token (capability access_token_required);
// when hidden the parent group has display:none, so native validation is
// skipped. Scalar/attribute source assertions only -- no happy-dom DOM
// instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/index.html', import.meta.url), 'utf8');

function inputById(id) {
  const m = SRC.match(new RegExp('<input\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
  return m ? m[0] : '';
}

const NATIVE_REQUIRED = /\brequired(?=\s|>)/i;
const ARIA_REQUIRED = /\baria-required\s*=\s*"true"/i;

test('every aria-required input in src/index.html is natively required', () => {
  const inputs = SRC.match(/<input\b[^>]*>/gi) || [];
  const ariaInputs = inputs.filter((tag) => ARIA_REQUIRED.test(tag));
  assert.ok(ariaInputs.length >= 4,
    'expected the known aria-required controls in src/index.html');
  for (const tag of ariaInputs) {
    const id = (tag.match(/\bid\s*=\s*"([^"]+)"/i) || [])[1] || '(unknown)';
    assert.match(tag, NATIVE_REQUIRED,
      `#${id} declares aria-required="true" but lacks native required`);
  }
});

test('all four known login/2FA required controls keep both attributes', () => {
  for (const id of ['access-token', 'username', 'password', 'twofa-code']) {
    const tag = inputById(id);
    assert.ok(tag, `expected #${id} input in src/index.html`);
    assert.match(tag, ARIA_REQUIRED, `#${id} must declare aria-required="true"`);
    assert.match(tag, NATIVE_REQUIRED, `#${id} must be natively required`);
  }
});

test('access-token fix preserves the field contract', () => {
  const tag = inputById('access-token');
  assert.ok(tag, 'expected #access-token input in src/index.html');
  assert.match(tag, /\btype\s*=\s*"text"/i, 'must remain a text input');
  assert.match(tag, /\bname\s*=\s*"access_token"/i, 'name must be preserved');
  assert.match(tag, /\bautocomplete\s*=\s*"off"/i, 'autocomplete="off" must be preserved');
  assert.equal((tag.match(/\brequired(?=\s|>)/gi) || []).length, 1,
    'exactly one native required attribute');
  assert.equal((tag.match(/\baria-required\s*=/gi) || []).length, 1,
    'exactly one aria-required attribute');
});
