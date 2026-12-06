/**
 * UX regression: the Channels tab of server settings toasted "Channel settings
 * saved" whenever updateServer resolved, but request() resolves to {error} for
 * a refused save (it only throws on a transport failure). A rejected save was
 * therefore reported as success and the saved baseline was dropped, so the
 * rejected values looked saved until the next tab entry silently reloaded them.
 *
 * Scalar / source-wiring assertions only; no happy-dom DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { didChannelSettingsSave } from '../../src/js/modules/servers/parts/channel-settings-save.js';

const ui = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

test('a refused save response is not success', () => {
  assert.equal(didChannelSettingsSave({ error: { code: 403, message: 'Missing permission' } }), false,
    'an error response must not be reported as saved');
  assert.equal(didChannelSettingsSave({ error: { message: '' } }), false);
  assert.equal(didChannelSettingsSave(null), false, 'no response is not success');
  assert.equal(didChannelSettingsSave(undefined), false);
});

test('a stored save response is success', () => {
  assert.equal(didChannelSettingsSave({ id: '5', default_channel_id: '5' }), true);
  assert.equal(didChannelSettingsSave({ success: true }), true);
});

test('the Channels tab only reports success and resets the baseline for a stored save', () => {
  const guard = ui.indexOf('if (didChannelSettingsSave(result))');
  const success = ui.indexOf("window.showToast('Channel settings saved', 'success')");
  const reset = ui.indexOf('delete modal.dataset.channelsLoadedFor;', guard);
  assert.ok(guard !== -1, 'the save handler checks the outcome before reporting');
  assert.ok(success > guard, 'success is only reported inside the stored-save branch');
  assert.ok(reset > success, 'the saved baseline is reset only after a stored save');
  assert.match(ui, /Failed to save channel settings/,
    'a refused save is surfaced as an error');
  assert.match(ui, /catch \(err\) \{[\s\S]*?Failed to save channel settings/,
    'a thrown transport failure is surfaced too');
});
