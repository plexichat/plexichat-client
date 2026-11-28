/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): the legacy settings edit modal
 * (modules/settings/settings-profile.js) wrote every validation failure and
 * rejected save only into the form-level #edit-error banner. The offending
 * control kept no aria-invalid, had no aria-describedby link to the visible
 * message, and focus stayed on the submit button -- while the sibling
 * settings/profile/edit.js surface already routes the same form through the
 * shared field-error helper. This surface now mirrors that accepted contract.
 *
 * Plain DOM stubs + scalar/attribute assertions only; no happy-dom DOM
 * deep-diff (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flagFieldError, clearFieldError } from '../../src/js/app/form-field-errors.js';

const src = readFileSync(
  new URL('../../src/js/modules/settings/settings-profile.js', import.meta.url),
  'utf8',
);

function stubEl(id) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    id,
    value: '',
    dataset: {},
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

test('the shared helper wires aria-invalid, aria-describedby, alert, focus and clearing', () => {
  registry = { 'edit-input': stubEl('edit-input'), 'edit-error': stubEl('edit-error') };
  const input = registry['edit-input'];
  const error = registry['edit-error'];

  assert.equal(flagFieldError('edit-input', 'edit-error', 'This field is required.'), true);
  assert.equal(input.getAttribute('aria-invalid'), 'true', 'offending control is flagged invalid');
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('edit-error'), true, 'aria-describedby references the visible error');
  assert.equal(ids.map((id) => registry[id]).filter(Boolean).includes(error), true,
    'the referenced id resolves to the visible error node');
  assert.equal(error.getAttribute('role'), 'alert', 'the error announces itself');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'the alert is not downgraded to polite');
  assert.equal(input.focused, true, 'focus moves to the offending control');

  input.dispatch('input');
  assert.equal(input.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
  assert.equal((input.getAttribute('aria-describedby') || '').includes('edit-error'), false,
    'correction clears the aria-describedby link');
  assert.equal(error.textContent, '', 'correction clears the visible message');
  assert.equal(clearFieldError('edit-input', 'edit-error'), undefined, 'clear is idempotent');
});

test('the legacy edit modal imports and uses the accepted shared helper', () => {
  assert.match(src, /from '\.\.\/\.\.\/app\/form-field-errors\.js'/,
    'the module must import the shared field-error helper');
  assert.match(src, /\bflagFieldError\b/, 'flagFieldError must be used');
  assert.match(src, /\bclearFieldError\b/, 'clearFieldError must be used');
  assert.match(src, /const EDIT_ERROR_ID = 'edit-error'/, 'the inline error id must be named');
  assert.match(
    src,
    /function showEditError\(input, message\)[\s\S]*?flagFieldError\(input\?\.id, EDIT_ERROR_ID, message\)/,
    'showEditError must flag/link the offending control',
  );
  assert.match(
    src,
    /function clearEditError\(input\)[\s\S]*?clearFieldError\(input\?\.id, EDIT_ERROR_ID\)/,
    'clearEditError must clear the invalid state',
  );
});

test('every inline rejection path is linked instead of visible-only', () => {
  const start = src.indexOf('async function handleEditSubmit(');
  assert.ok(start >= 0, 'handleEditSubmit must exist');
  const end = src.indexOf('\nasync function ', start + 1);
  const body = src.slice(start, end === -1 ? undefined : end);

  assert.equal(/error\.textContent\s*=/.test(body), false,
    'no rejection path may write visible-only text into #edit-error');
  assert.ok(body.includes("showEditError(input, 'This field is required.')"),
    'an empty value must flag/link #edit-input');
  assert.ok(
    body.includes("showEditError(document.getElementById('current-password'), 'Current password is required.')"),
    'a missing current password must flag/link #current-password',
  );
  assert.ok(body.includes('showEditError(invalidInput, errorMsg)'),
    'a rejected update must flag/link the offending control');
  assert.ok(body.includes('clearEditError(input)'),
    'a stale invalid state must be cleared on a fresh submit');
});

test('a fresh modal open clears a previous attempt’s invalid state', () => {
  const start = src.indexOf('function showEditModal(');
  assert.ok(start >= 0, 'showEditModal must exist');
  const end = src.indexOf('\nfunction showPasswordModal(', start + 1);
  const body = src.slice(start, end === -1 ? undefined : end);
  assert.ok(body.includes('clearEditError(input)'), 'the reused input must be cleared on open');
  assert.ok(body.includes("clearEditError(document.getElementById('current-password'))"),
    'the reused password field must be cleared on open');
});
