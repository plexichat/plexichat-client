/**
 * UX-128 regression: the legacy Settings data-export submit handler disabled
 * the button and swapped in a "Submitting…" label but never exposed
 * aria-busy on the in-flight button or on the #data-export-modal dialog region.
 * The sibling submit handlers in the same module (delete-account) already mark
 * the button busy and clear it on hand-back.
 *
 * Plain stubs only -- no happy-dom and no DOM deep diffs. Scalar/attribute
 * assertions throughout.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  new URL('../../src/js/modules/settings/settings-ui.js', import.meta.url), 'utf8'
);

function extractDataExportHandler(source) {
  const marker = "submitBtn.textContent = 'Submitting…'";
  const at = source.indexOf(marker);
  assert.notEqual(at, -1, 'data-export submit marker present');
  const start = source.lastIndexOf("form.addEventListener('submit', async (e) => {", at);
  assert.notEqual(start, -1, 'data-export submit listener present');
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

const body = extractDataExportHandler(src);

function makeHarness() {
  function stubNode() {
    const attrs = Object.create(null);
    return {
      disabled: false,
      textContent: '',
      classList: { add() {}, remove() {} },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) { delete attrs[k]; },
    };
  }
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
      return null;
    },
  };
  const form = { querySelector: () => button };
  const win = { showToast() {} };
  let resolve;
  let reject;
  const gate = new Promise((res, rej) => { resolve = res; reject = rej; });
  const api = { requestDataExport: () => gate };
  const handler = new Function(
    'document', 'PlexiAPI', 'window', 'error', 'modal', 'form',
    'flagFieldError', 'clearFieldError', 'refreshList',
    `return async (e) => {\n${body}\n};`
  )(doc, api, win, error, modal, form, () => {}, () => {}, async () => {});
  return { handler, button, modal, gate, resolve, reject };
}

async function exercise(outcome) {
  const h = makeHarness();
  const pending = h.handler({ preventDefault() {} });
  await Promise.resolve();

  assert.equal(h.button.disabled, true, 'submit disabled while in flight');
  assert.equal(h.button.getAttribute('aria-busy'), 'true', 'button busy in flight');
  assert.equal(h.modal.getAttribute('aria-busy'), 'true', 'dialog region busy in flight');
  assert.match(h.button.textContent, /Submitting/, 'busy label shown');

  if (outcome === 'throw') h.reject(new Error('offline'));
  else if (outcome === 'error') h.resolve({ error: { code: 403, message: 'Incorrect password' } });
  else h.resolve({});
  await pending;

  assert.equal(h.button.disabled, false, 'submit re-enabled after settle');
  assert.equal(h.button.getAttribute('aria-busy'), null, 'button aria-busy cleared');
  assert.equal(h.modal.getAttribute('aria-busy'), null, 'dialog aria-busy cleared');
  assert.equal(h.button.textContent, 'Submit Request', 'label restored');
}

test('data-export submit exposes aria-busy on button and dialog while in flight', async () => {
  await exercise('error');
});

test('data-export submit clears aria-busy after a thrown network failure', async () => {
  await exercise('throw');
});

test('data-export submit clears aria-busy on success', async () => {
  await exercise('success');
});

test('legacy data-export handler follows the sibling busy-aria contract', () => {
  assert.equal(
    (body.match(/submitBtn\.setAttribute\('aria-busy', 'true'\)/g) || []).length, 1,
    'button marked busy once on start'
  );
  assert.equal(
    (body.match(/modal\?\.setAttribute\?\.\('aria-busy', 'true'\)/g) || []).length, 1,
    'dialog region marked busy once on start'
  );
  assert.equal(
    (body.match(/submitBtn\.removeAttribute\('aria-busy'\)/g) || []).length, 3,
    'error, catch and finally paths all clear button aria-busy'
  );
  assert.equal(
    (body.match(/modal\?\.removeAttribute\?\.\('aria-busy'\)/g) || []).length, 3,
    'error, catch and finally paths all clear dialog aria-busy'
  );
});
