/**
 * UX-93 regression: the legacy settings delete-account submit handler must
 * expose aria-busy while the deletion request is in flight. Its sibling
 * implementation (settings/account/delete.js) already does.
 *
 * Plain stubs only -- no happy-dom and no DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  new URL('../../src/js/modules/settings/settings-ui.js', import.meta.url), 'utf8'
);
const sibling = readFileSync(
  new URL('../../src/js/settings/account/delete.js', import.meta.url), 'utf8'
);

function extractDeleteHandler(source) {
  const marker = "submitBtn.textContent = 'Scheduling Deletion...'";
  const at = source.indexOf(marker);
  assert.notEqual(at, -1, 'delete submit marker present');
  const start = source.lastIndexOf("form.addEventListener('submit', async (e) => {", at);
  assert.notEqual(start, -1, 'delete submit listener present');
  const arrow = source.indexOf('=> {', start);
  const bodyStart = source.indexOf('{', arrow) + 1;
  let depth = 1;
  let i = bodyStart;
  for (; i < source.length && depth > 0; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
  }
  assert.equal(depth, 0, 'handler body balanced');
  return source.slice(bodyStart, i - 1);
}

const body = extractDeleteHandler(src);

function makeHarness() {
  const attrs = Object.create(null);
  const button = {
    disabled: false,
    textContent: 'Confirm Deletion',
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    removeAttribute(k) { delete attrs[k]; },
  };
  const error = { textContent: '' };
  const modal = { classList: { add() {}, remove() {} } };
  const doc = {
    getElementById(id) {
      if (id === 'delete-password') return { value: 'pw' };
      if (id === 'delete-2fa-code') return { value: '123456', trim() { return this.value; } };
      return null;
    },
  };
  const form = { querySelector: () => button };
  const win = { showToast() {}, location: { replace() {} } };
  let resolve;
  let reject;
  const gate = new Promise((res, rej) => { resolve = res; reject = rej; });
  const api = { deleteAccount: () => gate };
  const handler = new Function(
    'document', 'PlexiAPI', 'window', 'error', 'modal', 'form',
    'setTimeout', 'removeStorage', 'clearFieldError', 'flagFieldError',
    `return async (e) => {\n${body}\n};`
  )(doc, api, win, error, modal, form, () => {}, () => {}, () => {}, () => {});
  return { handler, button, error, gate, resolve, reject };
}

async function exercise(fail) {
  const h = makeHarness();
  const pending = h.handler({ preventDefault() {} });
  await Promise.resolve();

  assert.equal(h.button.disabled, true, 'submit disabled while in flight');
  assert.equal(h.button.getAttribute('aria-busy'), 'true', 'aria-busy set in flight');
  assert.match(h.button.textContent, /Scheduling/, 'busy label shown');

  if (fail) h.reject(new Error('offline'));
  else h.resolve({ error: { code: 401, message: 'invalid' } });
  await pending;

  assert.equal(h.button.disabled, false, 'submit re-enabled after settle');
  assert.equal(h.button.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
  assert.equal(h.button.textContent, 'Confirm Deletion', 'label restored');
}

test('delete-account submit exposes aria-busy in flight and clears it on API error', async () => {
  await exercise(false);
});

test('delete-account submit clears aria-busy after a network failure', async () => {
  await exercise(true);
});

test('legacy handler matches the sibling delete.js busy contract', () => {
  assert.match(body, /submitBtn\.setAttribute\('aria-busy', 'true'\)/);
  assert.equal(
    (body.match(/submitBtn\.removeAttribute\('aria-busy'\)/g) || []).length, 2,
    'both hand-back paths clear aria-busy'
  );
  assert.match(sibling, /submitBtn\.setAttribute\('aria-busy', 'true'\)/);
  assert.match(sibling, /submitBtn\.removeAttribute\('aria-busy'\)/);
});
