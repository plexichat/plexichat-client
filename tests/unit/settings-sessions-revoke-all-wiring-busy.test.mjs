/**
 * Regression: the Active Sessions "Revoke All Other Sessions" control was
 * dead in the settings page -- setupRevokeAllSessions() was exported but the
 * bootstrap never called it, so the button had no click handler -- and even
 * when invoked the revoke had no in-flight guard, so an impatient double
 * click could fire two revoke-all writes. The other revoke controls
 * (per-session, per-device) already disable themselves while pending.
 *
 * Scalar / attribute assertions only; no happy-dom DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bootstrap = readFileSync(
  new URL('../../src/js/settings/bootstrap.js', import.meta.url),
  'utf8'
);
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

const body = fnBody('revokeAllSessions');

function stubButton() {
  const attrs = Object.create(null);
  return {
    disabled: false,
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
  const toasts = [];
  const doc = { getElementById() { return button; } };
  const win = {
    showToast(msg, kind) { toasts.push({ msg: String(msg), kind: String(kind) }); },
  };
  let resolveGate;
  let rejectGate;
  const gate = new Promise((res, rej) => { resolveGate = res; rejectGate = rej; });
  let calls = 0;
  const api = { request() { calls += 1; return gate; } };
  const runner = new Function(
    'window', 'document', 'PlexiAPI', 'confirm', 'loadSessions',
    `return async () => {\n${body}\n};`
  )(win, doc, api, () => true, async () => {});
  return {
    runner, button, toasts, resolveGate, rejectGate,
    get calls() { return calls; },
  };
}

async function exercise(settle) {
  const h = makeHarness();
  const pending = h.runner();

  assert.equal(h.button.disabled, true, 'revoke-all disabled while in flight');
  assert.equal(h.button.getAttribute('aria-busy'), 'true',
    'busy state announced to assistive tech in flight');

  if (settle === 'reject') h.rejectGate(new Error('offline'));
  else h.resolveGate({ error: { message: 'nope' } });
  await pending;

  assert.equal(h.button.disabled, false, 'button re-enabled after settle');
  assert.equal(h.button.getAttribute('aria-busy'), null,
    'busy state cleared after settle');
  assert.equal(h.toasts.filter((t) => t.kind === 'error').length, 1,
    'the failure is surfaced exactly once');
}

test('revoke-all exposes aria-busy in flight and clears it on an API error', async () => {
  await exercise('error');
});

test('revoke-all clears aria-busy after a thrown network failure', async () => {
  await exercise('reject');
});

test('an already-disabled revoke-all button does not start a second request', async () => {
  const h = makeHarness({ alreadyDisabled: true });
  await h.runner();
  assert.equal(h.calls, 0, 'no second revoke-all request was issued');
  assert.equal(h.button.getAttribute('aria-busy'), null,
    'an ignored activation must not mark the button busy');
});

test('the settings bootstrap binds the revoke-all button', () => {
  assert.match(
    bootstrap,
    /import \{[^}]*\bsetupRevokeAllSessions\b[^}]*\} from '\.\/sessions\/index\.js'/,
    'bootstrap imports setupRevokeAllSessions'
  );
  assert.match(bootstrap, /\bsetupRevokeAllSessions\(\)/,
    'bootstrap calls setupRevokeAllSessions so the button is live');
});
