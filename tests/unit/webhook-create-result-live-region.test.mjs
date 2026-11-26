/**
 * A11y regression (WCAG 4.1.3 Status Messages): the "Create Webhook" form's
 * inline result element (#webhook-create-result) is the sole inline feedback
 * for the async PlexiAPI.createWebhook() round-trip ("Webhook created. Secret
 * shown below." / "Webhook created."). It used to be a plain
 * <div class="settings-hint"> with no role and no aria-live, so the outcome of
 * the async action was never announced to screen readers. It is now a polite
 * status region. Scalar / attribute assertions on raw source bytes only;
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const uiSrc = readFileSync(
  process.env.PLEXICHAT_WEBHOOK_UI_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);
const dataSrc = readFileSync(
  process.env.PLEXICHAT_WEBHOOK_DATA_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-data.js', import.meta.url),
  'utf8',
);

function webhookResultTag() {
  const line = uiSrc
    .split('\n')
    .find((l) => l.includes('id="webhook-create-result"'));
  assert.ok(line, 'the inline #webhook-create-result node must exist in server-settings-ui.js');
  return line;
}

test('async webhook creation result is announced as a polite status', () => {
  const tag = webhookResultTag();
  assert.match(tag, /role="status"/, 'result node must be a status region');
  assert.match(tag, /aria-live="polite"/, 'result node must be announced politely');
  assert.doesNotMatch(tag, /aria-live="off"/, 'live region must not be silenced');
});

test('the result node has exactly one role and one aria-live', () => {
  const tag = webhookResultTag();
  assert.equal(
    (tag.match(/\brole\s*=/gi) || []).length,
    1,
    'exactly one role attribute',
  );
  assert.equal(
    (tag.match(/\baria-live\s*=/gi) || []).length,
    1,
    'exactly one aria-live attribute',
  );
});

test('the announced node is feedback for the async webhook create action', () => {
  assert.match(
    dataSrc,
    /await PlexiAPI\.createWebhook\(/,
    'webhook creation is an async round-trip',
  );
  assert.match(
    dataSrc,
    /getElementById\('webhook-create-result'\)/,
    'the result is written into the announced inline node',
  );
  assert.match(
    dataSrc,
    /resultEl\.textContent\s*=\s*'Webhook created/,
    'the async outcome writes the announced inline status',
  );
});
