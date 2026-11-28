/**
 * UX-134 regression: the thread reply submit handler disabled Send and swapped
 * in a "Sending…" label while PlexiAPI.sendThreadMessage() was in flight, but
 * never exposed aria-busy on the in-flight button or on the thread drawer
 * region. The sibling Join/Leave handlers in the same module already mark
 * their controls busy and clear it on every completion path.
 * Plain stubs only -- no happy-dom and no DOM deep diffs. Scalar/attribute
 * assertions throughout.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  new URL('../../src/js/features/thread.js', import.meta.url), 'utf8'
);

function extractReplySubmitBody(source) {
  const listener = "drawer.querySelector('#thread-form').addEventListener('submit', async (e)=>{";
  const at = source.indexOf("sendBtn.textContent = 'Sending…';");
  assert.notEqual(at, -1, 'reply submit marker present');
  const start = source.lastIndexOf(listener, at);
  assert.notEqual(start, -1, 'thread-form submit listener present');
  const bodyStart = start + listener.length;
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

const body = extractReplySubmitBody(src);

function stubEl(text = '') {
  const attrs = Object.create(null);
  return {
    textContent: text,
    value: '',
    disabled: false,
    dataset: {},
    classList: { contains: () => true, add() {}, remove() {} },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
    removeAttribute(k) { delete attrs[k]; },
  };
}

function harness() {
  const sendBtn = stubEl('Send');
  const inp = stubEl();
  inp.value = 'hello thread';
  const drawer = stubEl();
  const form = stubEl();
  drawer.querySelector = (sel) => {
    if (sel === '#thread-form') return form;
    if (sel === '#thread-input') return inp;
    return null;
  };
  form.querySelector = (sel) => (sel === 'button[type="submit"]' ? sendBtn : null);
  const toasts = [];
  const win = { showToast: (m, k) => toasts.push({ m: String(m), k: String(k) }) };
  let resolve;
  let reject;
  const gate = new Promise((res, rej) => { resolve = res; reject = rej; });
  let calls = 0;
  let refreshes = 0;
  let focuses = 0;
  const api = { sendThreadMessage: () => { calls += 1; return gate; } };
  const handler = new Function(
    'drawer', '_activeThreadId', 'PlexiAPI', 'window',
    'refreshThreadMessages', 'focusThreadComposer',
    `return async (e) => {\n${body}\n};`
  )(drawer, 'thread-busy-1', api, win, async () => { refreshes += 1; }, () => { focuses += 1; });
  return {
    handler, sendBtn, drawer, inp, toasts, gate, resolve, reject,
    get calls() { return calls; },
    get refreshes() { return refreshes; },
    get focuses() { return focuses; },
  };
}

async function exercise(outcome) {
  const h = harness();
  const pending = h.handler({ preventDefault() {} });
  assert.equal(h.calls, 1, 'the reply POST started');
  assert.equal(h.sendBtn.disabled, true, 'Send disabled in flight');
  assert.match(h.sendBtn.textContent, /Sending/, 'busy label shown');
  assert.equal(h.sendBtn.getAttribute('aria-busy'), 'true', 'button busy in flight');
  assert.equal(h.drawer.getAttribute('aria-busy'), 'true', 'thread region busy in flight');

  if (outcome === 'throw') h.reject(new Error('offline'));
  else if (outcome === 'error') h.resolve({ error: { message: 'refused' } });
  else h.resolve({});
  await pending;

  assert.equal(h.sendBtn.disabled, false, 'Send re-enabled after settle');
  assert.equal(h.sendBtn.textContent, 'Send', 'label restored');
  assert.equal(h.sendBtn.getAttribute('aria-busy'), null, 'button aria-busy cleared');
  assert.equal(h.drawer.getAttribute('aria-busy'), null, 'region aria-busy cleared');
  assert.equal(h.focuses, 1, 'focus handed back to the composer');
  if (outcome === 'success') {
    assert.equal(h.refreshes, 1, 'thread refreshed after success');
  } else {
    assert.equal(h.inp.value, 'hello thread', 'draft restored on failure');
    assert.ok(h.toasts.some((t) => t.k === 'error'), 'failure announced');
  }
}

test('thread reply submit exposes aria-busy on button and drawer while in flight', async () => {
  await exercise('success');
});

test('thread reply submit clears aria-busy on a resolved API error', async () => {
  await exercise('error');
});

test('thread reply submit clears aria-busy after a thrown network failure', async () => {
  await exercise('throw');
});

test('reply submit follows the sibling busy-aria contract', () => {
  assert.equal(
    (body.match(/sendBtn\.setAttribute\('aria-busy', 'true'\)/g) || []).length, 1,
    'button marked busy once on start'
  );
  assert.equal(
    (body.match(/drawer\.setAttribute\('aria-busy', 'true'\)/g) || []).length, 1,
    'thread region marked busy once on start'
  );
  assert.equal(
    (body.match(/removeAttribute\('aria-busy'\)/g) || []).length, 6,
    'error, catch and finally paths all clear button and region aria-busy'
  );
});
