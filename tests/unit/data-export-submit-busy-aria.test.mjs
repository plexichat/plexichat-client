/**
 * UX-146 regression: the modern DSAR export submit handler disabled its button
 * and painted a "Submitting\u2026" label while PlexiAPI.requestDataExport() was
 * in flight, but never set aria-busy on the button or its dialog region -- unlike
 * the sibling settings submit handlers, which mark both busy and clear it on
 * every completion path. Plain stubs only; scalar/attribute assertions, no
 * happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/settings/account/data-export.js', import.meta.url), 'utf8'
);

function extractHandler(source) {
  const marker = "submitBtn.innerHTML = window.renderSpinner('sm') + ' Submitting\u2026';";
  const at = source.indexOf(marker);
  assert.notEqual(at, -1, 'modern data-export submit marker present');
  const start = source.lastIndexOf("form.addEventListener('submit', async (e) => {", at);
  assert.notEqual(start, -1, 'modern data-export submit listener present');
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

const BODY = extractHandler(SRC);

function stubNode() {
  const attrs = Object.create(null);
  return {
    disabled: false,
    textContent: '',
    innerHTML: '',
    dataset: {},
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
    removeAttribute(k) { delete attrs[k]; },
  };
}

function makeHarness() {
  const button = stubNode();
  button.textContent = 'Submit Request';
  const modal = stubNode();
  const password = { value: 'pw' };
  const format = { value: 'json' };
  const error = { textContent: '' };
  const doc = {
    getElementById(id) {
      if (id === 'data-export-password') return password;
      if (id === 'data-export-format') return format;
      if (id === 'data-export-modal') return modal;
      return null;
    },
  };
  const form = { querySelector: () => button };
  const win = { renderSpinner: () => '', showToast() {} };
  let resolve;
  let reject;
  const gate = new Promise((res, rej) => { resolve = res; reject = rej; });
  const api = { requestDataExport: () => gate };
  const handler = new Function(
    'document', 'PlexiAPI', 'window', 'error', 'form', 'showToast',
    'flagFieldError', 'clearFieldError', 'refreshList',
    'syncDataExportLiveOwner', 'clearDataExportStatus',
    'announceDataExportStatus', 'closeModal',
    `return async (e) => {\n${BODY}\n};`
  )(doc, api, win, error, form, () => {}, () => {}, () => {}, async () => {},
    () => {}, () => {}, () => {}, () => {});
  return { handler, button, modal, resolve, reject };
}

async function exercise(outcome) {
  const h = makeHarness();
  const pending = h.handler({ preventDefault() {} });
  await Promise.resolve();

  assert.equal(h.button.disabled, true, 'submit disabled in flight');
  assert.equal(h.button.getAttribute('aria-busy'), 'true', 'button aria-busy in flight');
  assert.equal(h.modal.getAttribute('aria-busy'), 'true', 'dialog region aria-busy in flight');
  assert.match(h.button.innerHTML, /Submitting/, 'busy label shown');

  if (outcome === 'throw') h.reject(new Error('offline'));
  else if (outcome === 'error') h.resolve({ error: { code: 403, message: 'Incorrect password' } });
  else h.resolve({});
  await pending;

  assert.equal(h.button.disabled, false, 'submit re-enabled after settle');
  assert.equal(h.button.getAttribute('aria-busy'), null, 'button aria-busy cleared');
  assert.equal(h.modal.getAttribute('aria-busy'), null, 'dialog aria-busy cleared');
  assert.equal(h.button.textContent, 'Submit Request', 'label restored');
}

test('data-export submit marks button and dialog busy in flight, clears on API error', async () => {
  await exercise('error');
});

test('data-export submit clears busy after a rejected request', async () => {
  await exercise('throw');
});

test('data-export submit clears busy on success', async () => {
  await exercise('success');
});

test('data-export submit follows the sibling busy-aria contract on every path', () => {
  assert.equal(
    (BODY.match(/submitBtn\.setAttribute\('aria-busy', 'true'\)/g) || []).length, 1,
    'button marked busy once on start'
  );
  assert.equal(
    (BODY.match(/exportModal\?\.setAttribute\?\.\('aria-busy', 'true'\)/g) || []).length, 1,
    'dialog region marked busy once on start'
  );
  assert.equal(
    (BODY.match(/submitBtn\.removeAttribute\('aria-busy'\)/g) || []).length, 3,
    'error, catch and finally paths all clear button aria-busy'
  );
  assert.equal(
    (BODY.match(/exportModal\?\.removeAttribute\?\.\('aria-busy'\)/g) || []).length, 3,
    'error, catch and finally paths all clear dialog aria-busy'
  );
});
