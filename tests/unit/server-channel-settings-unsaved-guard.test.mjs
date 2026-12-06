/**
 * UX regression: re-entering the server-settings Channels tab silently threw
 * away the user's un-saved channel choices, because every entry rebuilds both
 * selects from the saved server state. The guard must ask first, keep the
 * draft when the warning is declined, and fail closed with no confirmer.
 *
 * Scalar / string assertions only; no happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHANNEL_SETTINGS_DISCARD_MESSAGE,
  hasUnsavedChannelSettings,
  mayDiscardChannelSettings,
  normalizeChannelSetting,
  shouldReloadChannelSettings,
} from '../../src/js/modules/servers/parts/channel-settings-draft.js';

const ui = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

test('normalizeChannelSetting treats every "none" sentinel as the empty option', () => {
  for (const none of [null, undefined, '', 0, '0', ' 0 ']) {
    assert.equal(normalizeChannelSetting(none), '', `${String(none)} means no channel`);
  }
  assert.equal(normalizeChannelSetting(5), '5');
  assert.equal(normalizeChannelSetting(' 5 '), '5');
});

test('hasUnsavedChannelSettings only flags a real change', () => {
  assert.equal(hasUnsavedChannelSettings({
    currentDefaultId: '', currentSystemId: '',
    savedDefaultId: null, savedSystemId: '0',
  }), false, 'none sentinels are equivalent to the empty option');

  assert.equal(hasUnsavedChannelSettings({
    currentDefaultId: '7', currentSystemId: '',
    savedDefaultId: '5', savedSystemId: '',
  }), true, 'a changed default channel is a draft');

  assert.equal(hasUnsavedChannelSettings({
    currentDefaultId: '5', currentSystemId: '8',
    savedDefaultId: '5', savedSystemId: '',
  }), true, 'a changed system channel is a draft');
});

test('mayDiscardChannelSettings fails closed and asks before discarding', () => {
  assert.equal(mayDiscardChannelSettings(false), true, 'a clean tab needs no warning');
  assert.equal(mayDiscardChannelSettings(true), false, 'no confirmer means keep the draft');

  const asked = [];
  const declined = mayDiscardChannelSettings(true, (message) => {
    asked.push(message);
    return false;
  });
  assert.equal(declined, false, 'declining keeps the draft');
  assert.deepEqual(asked, [CHANNEL_SETTINGS_DISCARD_MESSAGE], 'the warning names the draft');

  assert.equal(mayDiscardChannelSettings(true, () => true), true, 'accepting discards it');
});

test('shouldReloadChannelSettings loads a fresh tab, guards a dirty one', () => {
  const saved = { savedDefaultId: '5', savedSystemId: '6' };

  assert.equal(shouldReloadChannelSettings({ loaded: false, ...saved }), true,
    'a tab that was never loaded must load');

  assert.equal(shouldReloadChannelSettings({
    loaded: true, currentDefaultId: '5', currentSystemId: '6', ...saved,
  }), true, 'an unchanged tab may reload');

  assert.equal(shouldReloadChannelSettings({
    loaded: true, currentDefaultId: '7', currentSystemId: '6', ...saved,
  }), false, 'a dirty tab with no confirmer keeps its draft');

  assert.equal(shouldReloadChannelSettings({
    loaded: true, currentDefaultId: '7', currentSystemId: '6', ...saved,
    confirmer: () => false,
  }), false, 'declining the warning keeps the draft');

  assert.equal(shouldReloadChannelSettings({
    loaded: true, currentDefaultId: '7', currentSystemId: '6', ...saved,
    confirmer: () => true,
  }), true, 'accepting the warning reloads');
});

test('the Channels tab wires the guard around its reload', () => {
  assert.match(ui, /import \{\s*shouldReloadChannelSettings,?\s*\} from '\.\/channel-settings-draft\.js'/,
    'the UI imports the guard');
  assert.match(ui, /const shouldReload = shouldReloadChannelSettings\(\{/,
    'the Channels entry asks the guard');
  assert.match(ui, /confirmer: \(message\) => window\.confirm\(message\)/,
    'the guard is backed by a user-visible confirmation');
  assert.match(ui, /if \(shouldReload\) \{\s*loadChannelSettings\(serverId\);\s*markChannelSettingsLoaded\(modal, serverId\);/,
    'only an accepted reload rebuilds the selects, then records the new baseline');
  assert.match(ui, /delete modal\.dataset\.channelsLoadedFor;/,
    'reopening (and a successful save) drops the stale baseline');
});
