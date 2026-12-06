// Regression: the Forward dialog's validation failure was toast-only -- the
// target <select> was never flagged, described by the visible message, or
// focused (WCAG 3.3.1/3.3.2/4.1.3). Scalar/attribute assertions only; happy-dom
// DOM objects are never deep-diffed (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
const state = { toasts: [] };
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;
const showToast = (message, type) => { state.toasts.push({ message, type }); };
globalThis.showToast = showToast;
win.showToast = showToast;
globalThis.PlexiAPI = {
  async getDMChannels() { return [{ id: 'dm-1', name: 'General' }]; },
  async forwardMessage() { return {}; },
};
win.PlexiAPI = globalThis.PlexiAPI;

const { showForwardModal } = await import('../../src/js/features/forward.js');
await showForwardModal({ id: 'm1', author_username: 'u', content: 'c' });

const select = document.getElementById('forward-target');
const error = document.getElementById('forward-error');
const btn = document.getElementById('confirm-forward-btn');
const flush = () => new Promise((resolve) => { globalThis.setImmediate(resolve); });

function assertLinked(pattern) {
  assert.equal(error.getAttribute('role'), 'alert', 'error is an announced alert');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'error is assertive');
  assert.match(error.textContent, pattern, 'message says what to fix');
  assert.equal(select.getAttribute('aria-invalid'), 'true', 'offending field flagged invalid');
  const ids = (select.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes(error.id), true, 'aria-describedby links the error');
  assert.equal(document.activeElement === select, true, 'focus moves to the failing control');
}

test('empty target: linked, announced and focused instead of toast-only', async () => {
  state.toasts.length = 0;
  select.value = '';
  btn.onclick();
  await flush();
  assertLinked(/select a target/i);
  assert.equal(state.toasts.some((t) => /select a target/i.test(t.message) && t.type === 'error'), true, 'toast parity kept');
});

test('correcting the target clears the flag, link and inline message', async () => {
  select.value = 'dm-1';
  select.dispatchEvent(new win.Event('change', { bubbles: true }));
  await flush();
  assert.equal(error.textContent, '', 'inline error cleared on correction');
  assert.equal(select.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
  const ids = (select.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes(error.id), false, 'aria-describedby link removed');
});

test('a refused forward links the returned reason to the target field', async () => {
  globalThis.PlexiAPI.forwardMessage = async () => ({ error: { message: 'nope' } });
  state.toasts.length = 0;
  btn.onclick();
  await flush();
  assertLinked(/nope/);
});
