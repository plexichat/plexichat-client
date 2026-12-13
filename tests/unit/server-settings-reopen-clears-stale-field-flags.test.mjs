/**
 * A11y regression after the emoji/sticker reopen fix (2e996d20): the reused
 * server-settings modal keeps every sub-form's DOM across sessions.
 * openServerSettings() runs on every open and already clears the overview
 * fields and the emoji/sticker upload pickers there, but the remaining
 * flagged sub-forms -- webhook create, webhook test, bot request and the
 * AutoMod rule editor -- were only cleared by a fresh submit (or, for
 * AutoMod, by the editor's own Create/Edit/Cancel reset). Closing the modal
 * after a failed submit and reopening it (possibly for another server)
 * resurfaced the stale aria-invalid flag, aria-describedby link and inline
 * error text when the user returned to those tabs; for the webhook channel
 * select and bot app select the tab loaders even rebuild the options
 * programmatically, which fires no input/change event to clear the flag.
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
const automodSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-automod.js', import.meta.url),
  'utf8',
);
// The stale-flag clears live in their own module; the per-open block calls it.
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

test('reopening server settings clears stale webhook and bot-request flags', () => {
  const reopen = reopenBlock();
  for (const [field, error] of [
    ['webhook-channel-select', 'webhook-create-error'],
    ['webhook-name-input', 'webhook-create-error'],
    ['webhook-test-id', 'webhook-test-id-error'],
    ['webhook-test-token', 'webhook-test-token-error'],
    ['bot-request-app-select', 'bot-request-app-error'],
  ]) {
    assert.ok(
      reopen.includes(`clearFieldError('${field}', '${error}')`),
      `reopening must clear the stale invalid state of #${field} flagged against #${error}`,
    );
  }
});

test('reopening server settings resets the AutoMod editor and its flags', () => {
  const reopen = reopenBlock();
  assert.ok(
    reopen.includes('resetAutomodEditor()'),
    'reopening must reset the AutoMod editor so a failed save in the previous visit cannot resurface flagged',
  );
  const start = automodSrc.indexOf('function resetAutomodEditor()');
  assert.ok(start >= 0, 'resetAutomodEditor must exist');
  const end = automodSrc.indexOf('\nasync function ', start + 1);
  const body = automodSrc.slice(start, end === -1 ? undefined : end);
  for (const [field, error] of [
    ['automod-rule-name', 'automod-rule-name-error'],
    ['automod-rule-priority', 'automod-priority-error'],
    ['automod-timeout-duration', 'automod-timeout-error'],
  ]) {
    assert.ok(
      body.includes(`clearFieldError('${field}', '${error}')`),
      `resetAutomodEditor must clear #${field} flagged against #${error}`,
    );
  }
});
