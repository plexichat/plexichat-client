/**
 * In-message "Join Server" button — network-failure recovery regression.
 *
 * window.joinServer() rejects when PlexiAPI's fetch rejects (offline, timeout,
 * CORS). The two in-message handlers used to `await` it without try/catch, so
 * the button stayed disabled on "Joining..." forever and nothing announced
 * what went wrong. These tests use plain stub objects and scalar/attribute
 * assertions only — no happy-dom DOM construction or deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  runJoinRequest,
  JOIN_BUTTON_LABELS,
  JOIN_NETWORK_ERROR_MESSAGE,
} from '../../src/js/modules/servers/join-button-feedback.js';

function stubButton() {
  const added = [];
  return {
    textContent: 'Join Server',
    disabled: false,
    added,
    classList: { add: (name) => added.push(name) },
  };
}

test('the button is disabled with a Joining label while the redeem is in flight', async () => {
  const btn = stubButton();
  let finish;
  const pending = runJoinRequest(
    btn,
    () => new Promise((resolve) => { finish = resolve; }),
    () => {},
  );
  assert.equal(btn.disabled, true, 'busy state must be immediate');
  assert.equal(btn.textContent, JOIN_BUTTON_LABELS.busy);
  finish({ id: 'server-1' });
  assert.equal(await pending, 'joined');
});

test('a rejected redeem restores the button and reports an actionable error', async () => {
  const btn = stubButton();
  const reported = [];
  const outcome = await runJoinRequest(
    btn,
    async () => { throw new TypeError('Failed to fetch'); },
    (message) => reported.push(message),
  );
  assert.equal(outcome, 'network-error');
  assert.equal(btn.disabled, false, 'the button must not stay stuck disabled');
  assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
  assert.equal(reported.length, 1);
  assert.equal(reported[0], JOIN_NETWORK_ERROR_MESSAGE);
  assert.match(reported[0], /check your connection/i);
});

test('a refused invite restores the button without a duplicate error', async () => {
  const btn = stubButton();
  const reported = [];
  const outcome = await runJoinRequest(btn, async () => null, (m) => reported.push(m));
  assert.equal(outcome, 'failed');
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, JOIN_BUTTON_LABELS.idle);
  assert.equal(reported.length, 0, 'joinServer already toasted the specific API reason');
});

test('both in-message handlers use the shared recovery and an announced error toast', () => {
  for (const rel of ['../../src/js/messages.js', '../../src/js/modules/messages/message-parser.js']) {
    const src = fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    assert.match(src, /runJoinRequest\(/, `${rel} must use the shared recovery helper`);
    assert.match(src, /window\.showToast\(message, ['"]error['"]\)/, `${rel} must announce the network error`);
    assert.match(src, /classList\.add\(['"]success['"]\)/, `${rel} must keep the joined success state`);
  }
});
