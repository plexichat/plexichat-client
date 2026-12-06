/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the "Test Execute" webhook
 * settings sub-form reported a missing ID/token only through an error toast.
 * Neither offending input was flagged aria-invalid, neither referenced the
 * visible message through aria-describedby, and focus never moved to the
 * invalid control. Both failures now go through the shared form-field-errors
 * helper (flag / link / announce / focus / clear), with toast copy preserved.
 *
 * Scalar source/attribute assertions only; no happy-dom DOM deep-diff. These
 * assertions fail against the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dataSrc = readFileSync(
  process.env.PLEXICHAT_WEBHOOK_DATA_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url),
  'utf8',
);
const uiSrc = readFileSync(
  process.env.PLEXICHAT_WEBHOOK_UI_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

function testMessageBody() {
  const start = dataSrc.indexOf('async function sendWebhookTestMessage(');
  assert.ok(start >= 0, 'sendWebhookTestMessage must exist in server-settings-data.js');
  const end = dataSrc.indexOf('\nasync function ', start + 1);
  return dataSrc.slice(start, end === -1 ? undefined : end);
}

test('webhook test validation reuses the shared field-error helper', () => {
  assert.ok(
    dataSrc.includes("from '../../../app/form-field-errors.js'"),
    'server-settings-data.js must import the shared helper (already used by webhook create)',
  );
  assert.match(dataSrc, /\bflagFieldError\b/, 'flagFieldError must be available');
  assert.match(dataSrc, /\bclearFieldError\b/, 'clearFieldError must be available');
});

test('missing id/token fields are flagged, linked and focused', () => {
  const body = testMessageBody();
  assert.ok(
    body.includes("flagFieldError('webhook-test-token', 'webhook-test-token-error', 'Webhook token is required')"),
    'a missing token must flag/link/announce/focus the token input',
  );
  assert.ok(
    body.includes("flagFieldError('webhook-test-id', 'webhook-test-id-error', 'Webhook ID is required')"),
    'a missing id must flag/link/announce/focus the id input',
  );
  assert.ok(
    body.indexOf("flagFieldError('webhook-test-token'") < body.indexOf("flagFieldError('webhook-test-id'"),
    'token is flagged first so the final focus lands on the first invalid field (id)',
  );
  assert.ok(
    body.includes("window.showToast('Webhook ID and token are required', 'error')"),
    'the original toast copy is preserved',
  );
});

test('stale invalid state is cleared at the start of a fresh submit', () => {
  const body = testMessageBody();
  assert.ok(
    body.includes("clearFieldError('webhook-test-id', 'webhook-test-id-error')"),
    'a stale id invalid state must be cleared on a fresh submit',
  );
  assert.ok(
    body.includes("clearFieldError('webhook-test-token', 'webhook-test-token-error')"),
    'a stale token invalid state must be cleared on a fresh submit',
  );
});

test('the test form renders linked inline live-region error nodes', () => {
  for (const id of ['webhook-test-id', 'webhook-test-token']) {
    const errorTag = uiSrc.split('\n').find((l) => l.includes(`id="${id}-error"`));
    assert.ok(errorTag, `#${id}-error inline node must exist`);
    assert.match(errorTag, /class="[^"]*error-message[^"]*field-error/, 'it uses shared error styling');
    assert.match(errorTag, /role="alert"/, 'the error is announced');
    assert.match(errorTag, /aria-live="assertive"/, 'the error is assertive');
    const inputTag = uiSrc.split('\n').find((l) => l.includes(`id="${id}"`));
    assert.ok(inputTag, `#${id} input must exist`);
    assert.match(inputTag, new RegExp(`aria-describedby="${id}-error"`), 'input links to its error node');
  }
});
