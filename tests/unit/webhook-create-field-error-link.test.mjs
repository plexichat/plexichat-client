/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): the "Create Webhook" form reported an
 * empty channel / name only through error toasts. The offending control kept no
 * aria-invalid, no aria-describedby link to the visible message, and focus
 * stayed on the submit button. Both validation failures now go through the
 * shared form-field-errors helper (flag / link / focus / clear).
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

function createWebhookBody() {
  const start = dataSrc.indexOf('async function createServerWebhook(');
  assert.ok(start >= 0, 'createServerWebhook must exist in server-settings-data.js');
  const end = dataSrc.indexOf('\nasync function ', start + 1);
  return dataSrc.slice(start, end === -1 ? undefined : end);
}

test('webhook create validation reuses the shared field-error helper', () => {
  assert.ok(
    dataSrc.includes("from '../../../app/form-field-errors.js'"),
    'server-settings-data.js must import the shared field-error helper',
  );
  assert.match(dataSrc, /\bflagFieldError\b/, 'flagFieldError must be imported');
  assert.match(dataSrc, /\bclearFieldError\b/, 'clearFieldError must be imported');
});

test('empty channel and name are flagged, linked and focused', () => {
  const body = createWebhookBody();
  assert.ok(
    body.includes("flagFieldError('webhook-channel-select', 'webhook-create-error', 'Select a channel for the webhook')"),
    'a missing channel must flag the channel select and link the visible error',
  );
  assert.ok(
    body.includes("flagFieldError('webhook-name-input', 'webhook-create-error', 'Webhook name is required')"),
    'a missing name must flag the name input and link the visible error',
  );
});

test('stale invalid state is cleared on a fresh submit', () => {
  const body = createWebhookBody();
  assert.ok(
    body.includes("clearFieldError('webhook-channel-select', 'webhook-create-error')"),
    'channel invalid state must be cleared at the start of submit',
  );
  assert.ok(
    body.includes("clearFieldError('webhook-name-input', 'webhook-create-error')"),
    'name invalid state must be cleared at the start of submit',
  );
});

test('the create form renders an inline field-error node', () => {
  const line = uiSrc.split('\n').find((l) => l.includes('id="webhook-create-error"'));
  assert.ok(line, 'the inline #webhook-create-error node must exist in server-settings-ui.js');
  assert.match(line, /class="error-message"/, 'it uses the shared error-message styling');
  const result = uiSrc.split('\n').find((l) => l.includes('id="webhook-create-result"'));
  assert.ok(result && /role="status"/.test(result) && /aria-live="polite"/.test(result),
    'the async result status region must remain intact');
});
