/**
 * UX-143: the in-message Join Server button must advertise the pending redeem.
 *
 * Plain stub objects and scalar/attribute assertions only — no happy-dom DOM
 * construction or deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  runJoinRequest,
  JOIN_BUTTON_LABELS,
  JOIN_NETWORK_ERROR_MESSAGE,
} from '../../src/js/modules/servers/join-button-feedback.js';

function stubButton() {
  const attrs = Object.create(null);
  return {
    textContent: JOIN_BUTTON_LABELS.idle,
    disabled: false,
    attrs,
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
  };
}

function assertIdle(btn) {
  assert.equal(btn.disabled, false, 'button re-enabled after settle');
  assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle, 'idle label restored');
  assert.equal(btn.getAttribute('aria-busy'), null, 'busy state cleared');
}

test('join button is aria-busy from request start through the joined path', async () => {
  const btn = stubButton();
  let finish;
  const pending = runJoinRequest(
    btn,
    () => new Promise((resolve) => { finish = resolve; }),
    () => {},
  );
  assert.equal(btn.disabled, true, 'busy state is immediate');
  assert.equal(btn.textContent, JOIN_BUTTON_LABELS.busy, 'visible busy label');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy exposed while in flight');
  finish({ id: 'srv-1' });
  assert.equal(await pending, 'joined');
  assert.equal(btn.textContent, JOIN_BUTTON_LABELS.joined, 'joined label kept');
  assert.equal(btn.disabled, true, 'joined state keeps the button disabled');
  assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared after settle');
});

test('a refused invite clears aria-busy', async () => {
  const btn = stubButton();
  const reported = [];
  const outcome = await runJoinRequest(btn, async () => null, (m) => reported.push(m));
  assert.equal(outcome, 'failed');
  assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared on refusal');
  assertIdle(btn);
  assert.equal(reported.length, 0);
});

test('a rejected redeem clears aria-busy and reports the actionable error', async () => {
  const btn = stubButton();
  const reported = [];
  const outcome = await runJoinRequest(
    btn,
    async () => { throw new TypeError('Failed to fetch'); },
    (m) => reported.push(m),
  );
  assert.equal(outcome, 'network-error');
  assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared on rejection');
  assertIdle(btn);
  assert.equal(reported.length, 1);
  assert.equal(reported[0], JOIN_NETWORK_ERROR_MESSAGE);
});

test('finally clears busy even when the error reporter throws', async () => {
  const btn = stubButton();
  await assert.rejects(
    runJoinRequest(
      btn,
      async () => { throw new Error('offline'); },
      () => { throw new Error('toast failed'); },
    ),
  );
  assert.equal(btn.getAttribute('aria-busy'), null, 'finally releases busy on every path');
});
