/**
 * Regression after the webhook/bot-request/AutoMod field-flag reopen fix
 * (11141c58): that fix cleared the aria-invalid field errors in the reused
 * server-settings modal on every open, but the sibling status copy of the
 * same two sub-forms was left behind. #bot-request-result is written on
 * every bot-request attempt ('Please select an application.', 'Error: ...'
 * or the success text) and #webhook-create-result on a successful webhook
 * create; neither the per-open populate block nor the tab loaders
 * (loadServerBots / loadServerWebhooks, which only rebuild their lists and
 * selects) ever clear them. Closing the modal after a failed bot request
 * and reopening it -- possibly for another server -- resurfaced the stale
 * outcome text in the Bots tab even though its field flag was cleared.
 *
 * The last remaining status copy of the reused modal was the sibling
 * capacity counters of the emoji/sticker pickers: #emoji-limit-hint and
 * #sticker-limit-hint are role=status nodes written only on a successful
 * tab load (setLimitHint in the emoji/sticker loaders), neither loader
 * touches them on its error path, and the per-open reset -- which already
 * cleared their upload errors -- never reset them. Reopening (possibly
 * for another server) resurfaced the previous server's "N / 50 slots
 * used" text and aria-label until, or unless, the new load succeeded.
 *
 * Scalar source assertions only -- no happy-dom DOM deep-diff. These
 * assertions fail against the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const uiSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);
// The stale-copy clears live in their own module; the per-open block calls it.
const resetSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-form-reset.js', import.meta.url),
  'utf8',
);

function reopenBlock() {
  const start = uiSrc.indexOf('// Populate form with current values');
  assert.ok(start >= 0, 'the per-open populate block must exist');
  const end = uiSrc.indexOf('// Hide tabs based on permissions', start);
  assert.ok(end > start, 'the populate block must end before the tab gate');
  const block = uiSrc.slice(start, end);
  assert.ok(block.includes('resetServerSettingsFormState()'),
    'the per-open populate block must reset the stale sub-form state');
  return `${block}\n${resetSrc}`;
}

test('reopening server settings clears stale bot-request and webhook-create result copy', () => {
  const reopen = reopenBlock();
  for (const resultId of ['webhook-create-result', 'bot-request-result']) {
    assert.ok(
      reopen.includes(`document.getElementById('${resultId}').textContent = '';`),
      `reopening must clear the stale outcome copy of #${resultId}`,
    );
  }
});

test('reopening server settings resets stale emoji and sticker limit hints', () => {
  const reopen = reopenBlock();
  assert.ok(
    resetSrc.includes("import { setLimitHint } from './limit-hint-aria.js';"),
    'the per-open reset must route the limit hints through the shared helper',
  );
  for (const hintId of ['emoji-limit-hint', 'sticker-limit-hint']) {
    assert.ok(
      reopen.includes(`setLimitHint(document.getElementById('${hintId}'), 0);`),
      `reopening must reset the stale capacity copy of #${hintId} to the initial 0 / 50`,
    );
    assert.ok(
      !reopen.includes(`document.getElementById('${hintId}').textContent`),
      `#${hintId} must not be rewritten directly, or its aria-label would diverge from the painted text`,
    );
  }
});
