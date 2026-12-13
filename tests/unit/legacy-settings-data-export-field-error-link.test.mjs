/**
 * UX-101 sweep regression: the legacy settings data-export sub-form in
 * modules/settings/settings-ui.js reported a rejected request only as visible
 * text in #data-export-error. The offending #data-export-password control kept
 * no aria-invalid, had no aria-describedby link and never received focus --
 * while its sibling surfaces (settings/account/data-export.js and setupAvatar()
 * in the same module) already route failures through the shared field-error
 * helper. This surface now mirrors that accepted contract.
 *
 * Plain DOM stubs + scalar/attribute assertions only; no happy-dom DOM
 * deep-diff (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flagFieldError, clearFieldError } from '../../src/js/app/form-field-errors.js';

const src = readFileSync(
  new URL('../../src/js/modules/settings/settings-ui.js', import.meta.url),
  'utf8',
);

function stubEl(id) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    id,
    value: '',
    textContent: '',
    focused: false,
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    removeAttribute(name) { attrs.delete(name); },
    hasAttribute(name) { return attrs.has(name); },
    focus() { this.focused = true; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatch(type) { (listeners.get(type) || []).forEach((fn) => fn()); },
  };
}

let registry = {};
globalThis.document = { getElementById(id) { return registry[id] || null; } };

test('shared helper flags, links, announces, focuses and clears on correction', () => {
  registry = {
    'data-export-password': stubEl('data-export-password'),
    'data-export-error': stubEl('data-export-error'),
  };
  const field = registry['data-export-password'];
  const error = registry['data-export-error'];

  assert.equal(flagFieldError('data-export-password', 'data-export-error', 'Incorrect password. Please try again.'), true);
  assert.equal(error.textContent, 'Incorrect password. Please try again.', 'visible message still shown');
  assert.equal(error.getAttribute('role'), 'alert', 'announced as alert');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
  assert.equal(field.getAttribute('aria-invalid'), 'true', 'password field flagged invalid');
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('data-export-error'), true, 'visible error linked via aria-describedby');
  assert.equal(ids.map((id) => registry[id]).filter(Boolean).includes(error), true, 'link resolves to the error node');
  assert.equal(field.focused, true, 'focus moves to the offending field');

  field.dispatch('input');
  assert.equal(field.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
  assert.equal((field.getAttribute('aria-describedby') || '').includes('data-export-error'), false,
    'correction clears the stale link');
  assert.equal(error.textContent, '', 'correction clears the message');
  assert.equal(clearFieldError('data-export-password', 'data-export-error'), undefined, 'clear is idempotent');
});

function submitBody() {
  const marker = "submitBtn.textContent = 'Submitting…';";
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, 'legacy data-export submit marker present');
  const start = src.lastIndexOf("form.addEventListener('submit', async (e) => {", at);
  assert.notEqual(start, -1, 'data-export submit listener present');
  const arrow = src.indexOf('=> {', start);
  const bodyStart = src.indexOf('{', arrow) + 1;
  let depth = 1;
  let i = bodyStart;
  for (; i < src.length && depth > 0; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
  }
  assert.equal(depth, 0, 'handler body balanced');
  return src.slice(bodyStart, i - 1);
}

test('legacy data-export form imports and reuses the accepted shared helper', () => {
  assert.match(src, /from '\.\.\/\.\.\/app\/form-field-errors\.js'/,
    'the module must import the shared field-error helper');
  assert.match(src, /clearFieldError\('data-export-password', 'data-export-error'\)/,
    'a reused form must clear stale field state');
  assert.match(src, /clearFieldError\('data-export-password', 'data-export-error'\)[\s\S]*?flagFieldError\('data-export-password', 'data-export-error'/,
    'the shared contract is used for both clearing and flagging');
});

test('only a wrong-password rejection flags the field; other failures stay banner-only', () => {
  const body = submitBody();
  // A 403 names the password: flag/link/focus it via the shared helper.
  assert.match(body, /result\.error\.code === 403\) \{\s*flagFieldError\('data-export-password', 'data-export-error', msg\)/,
    'the 403 wrong-password branch flags the password field');
  // A 429/400/500 may follow a correct password, and a thrown failure never
  // reached validation: like settings/account/data-export.js those stay
  // banner-only instead of flagging the password (WCAG 3.3.1).
  assert.ok(body.includes('error.textContent = msg'),
    'a non-403 rejection stays visible as banner text');
  assert.equal(body.includes("flagFieldError('data-export-password', 'data-export-error', 'Failed to submit request')"), false,
    'a thrown failure must not flag the password field');
  assert.ok(body.includes("error.textContent = 'Failed to submit request'"),
    'a thrown failure stays visible as banner text');
  assert.match(body, /Incorrect password\. Please try again\./, 'wrong-password copy preserved');
  assert.match(body, /one export every 24 hours/, 'rate-limit copy preserved');
});

test('reopening the modal clears a prior attempt\'s invalid state', () => {
  const start = src.indexOf("requestBtn.addEventListener('click'");
  assert.ok(start >= 0, 'request button handler present');
  const body = src.slice(start, src.indexOf('});', start) + 3);
  assert.ok(body.includes("clearFieldError('data-export-password', 'data-export-error')"),
    'the reused form must clear the previous invalid state on open');
});
