/**
 * UX-185 sweep regression: the legacy delete-account submit handler in
 * modules/settings/settings-ui.js rendered its inline #delete-account-error
 * alert but left keyboard/screen-reader focus on the submit button. Its
 * siblings (settings/account/delete.js plus setupAvatar() and the data-export
 * form in the same module) already route failures through the shared helper.
 * A rejected submit now flags/links/focuses the offending credential field.
 *
 * Plain-stub DOM + scalar/attribute assertions only; no happy-dom.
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

test('shared helper moves keyboard focus to the first invalid delete field', () => {
  registry = {
    'delete-password': stubEl('delete-password'),
    'delete-2fa-code': stubEl('delete-2fa-code'),
    'delete-account-error': stubEl('delete-account-error'),
  };
  const field = registry['delete-password'];
  const error = registry['delete-account-error'];

  assert.equal(flagFieldError('delete-password', 'delete-account-error', 'Invalid password or 2FA code'), true);
  assert.equal(error.textContent, 'Invalid password or 2FA code', 'visible message still shown');
  assert.equal(error.getAttribute('role'), 'alert', 'announced as alert');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
  assert.equal(field.getAttribute('aria-invalid'), 'true', 'offending field flagged invalid');
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('delete-account-error'), true, 'error linked via aria-describedby');
  assert.equal(ids.map((id) => registry[id]).filter(Boolean).includes(error), true, 'link resolves to error node');
  assert.equal(field.focused, true, 'focus moves to the first invalid field');

  field.dispatch('input');
  assert.equal(field.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
  assert.equal((field.getAttribute('aria-describedby') || '').includes('delete-account-error'), false,
    'correction clears the stale link');
  assert.equal(error.textContent, '', 'correction clears the message');
  assert.equal(clearFieldError('delete-password', 'delete-account-error'), undefined, 'clear is idempotent');
});

function deleteSubmitBody() {
  const marker = "submitBtn.textContent = 'Scheduling Deletion...';";
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, 'legacy delete submit marker present');
  const start = src.lastIndexOf("form.addEventListener('submit', async (e) => {", at);
  assert.notEqual(start, -1, 'delete submit listener present');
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

test('legacy delete form imports and reuses the accepted shared helper', () => {
  assert.match(src, /from '\.\.\/\.\.\/app\/form-field-errors\.js'/,
    'the module must import the shared field-error helper');
  assert.match(src, /clearFieldError\('delete-password', 'delete-account-error'\)/,
    'a reused form must clear stale field state');
});

test('credential rejections flag the field; a thrown failure stays banner-only', () => {
  const body = deleteSubmitBody();
  assert.equal(/error\.textContent\s*=\s*errorMsg\b/.test(body), false,
    'a credential rejection must flag/link the credential field, not just write text');
  assert.ok(body.includes("flagFieldError('delete-password', 'delete-account-error', errorMsg)"),
    'rejected results route through flagFieldError');
  // A network/thrown failure never reached credential validation, so the
  // password may be correct: like settings/account/delete.js it must stay
  // banner-only on the assertive region instead of flagging the password.
  assert.equal(body.includes("flagFieldError('delete-password', 'delete-account-error', 'Failed to schedule deletion.')"), false,
    'a thrown failure must not flag the password field');
  assert.ok(body.includes("error.textContent = 'Failed to schedule deletion. Please try again.'"),
    'a thrown failure stays visible as banner text');
  assert.match(body, /Invalid password or 2FA code/, 'credential error copy preserved');
  assert.match(body, /Validation failed:/, 'validation error copy preserved');
});

test('enabled and success behaviour is unchanged', () => {
  const body = deleteSubmitBody();
  assert.equal((body.match(/submitBtn\.disabled = false/g) || []).length >= 2, true,
    'the submit button is re-enabled on both failure paths');
  for (const line of [
    "submitBtn.removeAttribute('aria-busy')",
    "submitBtn.textContent = 'Confirm Deletion'",
    "window.showToast('Account scheduled for deletion. Logging out...', 'success')",
    "modal.classList.add('hidden')",
  ]) {
    assert.ok(body.includes(line), `success/hand-back path preserved: ${line}`);
  }
});

test('reopening the modal clears a prior attempt\'s invalid state', () => {
  const start = src.indexOf("deleteBtn.addEventListener('click'");
  assert.ok(start >= 0, 'delete button click handler present');
  const body = src.slice(start, src.indexOf('});', start) + 3);
  assert.ok(body.includes("clearFieldError('delete-password', 'delete-account-error')"),
    'the reused form must clear the previous invalid state on open');
  assert.ok(body.includes("clearFieldError('delete-2fa-code', 'delete-account-error')"),
    'reopening must also clear the 2FA code field: a generic rejection flags both credential fields, and leaving the code stale-flagged/linked to the cleared alert after form.reset() mislabels a fresh form (sibling settings/account/delete.js clears both on open)');
});
