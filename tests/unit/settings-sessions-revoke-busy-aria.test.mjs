/**
 * Regression: the Active Sessions "Revoke" button was disabled and replaced
 * with a spinner while PlexiAPI.revokeSession was in flight, but that state
 * was purely visual -- no aria-busy was exposed, so assistive tech had no way
 * to know the revoke was still running. The sibling device revoke and every
 * other async settings action already publish/clear aria-busy.
 *
 * Scalar / attribute assertions only; no happy-dom DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/settings/sessions/index.js', import.meta.url),
  'utf8'
);

function fnBody(name) {
  const start = SRC.indexOf(`export async function ${name}(`);
  assert.notEqual(start, -1, `${name} must be defined`);
  const brace = SRC.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') {
      depth -= 1;
      if (depth === 0) return SRC.slice(brace + 1, i);
    }
  }
  assert.fail(`unterminated function ${name}`);
}

const body = fnBody('revokeSession');

function stubButton() {
  const attrs = Object.create(null);
  return {
    disabled: false,
    innerHTML: 'Revoke',
    dataset: {},
    closest() { return null; },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    removeAttribute(k) { delete attrs[k]; },
  };
}

function makeHarness({ alreadyDisabled = false } = {}) {
  const button = stubButton();
  button.disabled = alreadyDisabled;
  const doc = {
    activeElement: null,
    querySelector() { return button; },
    getElementById() { return null; },
  };
  const win = {
    escapeCssSelector: (v) => String(v),
    renderSpinner: () => '<span class="spinner"></span>',
    showToast() {},
  };
  let resolveGate;
  let rejectGate;
  const gate = new Promise((res, rej) => { resolveGate = res; rejectGate = rej; });
  let calls = 0;
  const api = { revokeSession: () => { calls += 1; return gate; } };
  const runner = new Function(
    'window', 'document', 'PlexiAPI', 'confirm', 'loadSessions',
    `return async (sessionId) => {\n${body}\n};`
  )(win, doc, api, () => true, async () => {});
  return { runner, button, gate, resolveGate, rejectGate, get calls() { return calls; } };
}

async function exercise(settle) {
  const h = makeHarness();
  const pending = h.runner('42');

  assert.equal(h.button.disabled, true, 'submit disabled while in flight');
  assert.equal(h.button.getAttribute('aria-busy'), 'true',
    'busy state announced to assistive tech in flight');
  assert.match(h.button.innerHTML, /spinner/, 'visual busy indicator present');

  if (settle === 'reject') h.rejectGate(new Error('offline'));
  else h.resolveGate({ error: { message: 'nope' } });
  await pending;

  assert.equal(h.button.disabled, false, 'button re-enabled after settle');
  assert.equal(h.button.getAttribute('aria-busy'), null,
    'busy state cleared after settle');
  assert.equal(h.button.innerHTML, 'Revoke', 'original label restored');
}

test('revoke button exposes aria-busy in flight and clears it on an API error', async () => {
  await exercise('error');
});

test('revoke button clears aria-busy after a thrown network failure', async () => {
  await exercise('reject');
});

test('an already-disabled revoke button does not start a second request', async () => {
  const h = makeHarness({ alreadyDisabled: true });
  await h.runner('42');
  assert.equal(h.calls, 0, 'no revoke request was issued while one is in flight');
  assert.equal(h.button.getAttribute('aria-busy'), null,
    'an ignored activation must not mark the button busy');
});

test('revoke handler sets and clears aria-busy on every hand-back path', () => {
  assert.match(body, /setAttribute\('aria-busy', 'true'\)/,
    'busy state is announced when the revoke starts');
  assert.equal(
    (body.match(/removeAttribute\('aria-busy'\)/g) || []).length,
    1,
    'a single finally path clears busy for both error and network failures'
  );
});
