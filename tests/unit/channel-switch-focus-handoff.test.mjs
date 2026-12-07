// Scalar/behavior regression: an explicit channel/server rail activation must
// hand focus to the composer (or the conversation heading), and a background
// switch must never steal focus. Plain object stubs only -- no happy-dom,
// no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { isRailTrigger, focusAfterChannelSwitch } = await import(
  '../../src/js/app/channel-switch-focus.js'
);

function fakeDoc({ composer = null, heading = null } = {}) {
  const byId = { 'message-input': composer, 'content-title': heading };
  return { getElementById: (id) => byId[id] || null };
}
function fakeFocusable(extra = {}) {
  const calls = [];
  return { calls, focus(opts) { calls.push(opts); }, ...extra };
}

test('channel and server rail rows are recognised', () => {
  assert.equal(isRailTrigger({ classList: { contains: (c) => c === 'channel-item' } }), true);
  assert.equal(isRailTrigger({ classList: { contains: (c) => c === 'server-item' } }), true);
  assert.equal(isRailTrigger({ classList: { contains: () => false } }), false);
  assert.equal(isRailTrigger(null), false);
  assert.equal(isRailTrigger({}), false);
});

test('explicit rail switch focuses the composer without scrolling', () => {
  const composer = fakeFocusable();
  assert.equal(focusAfterChannelSwitch(fakeDoc({ composer }), true), 'composer');
  assert.equal(composer.calls.length, 1);
  assert.deepEqual(composer.calls[0], { preventScroll: true });
});

test('disabled or missing composer falls back to the conversation heading', () => {
  const disabled = fakeFocusable({ disabled: true });
  const heading = fakeFocusable();
  assert.equal(focusAfterChannelSwitch(fakeDoc({ composer: disabled, heading }), true), 'heading');
  assert.equal(disabled.calls.length, 0);
  assert.equal(heading.tabIndex, -1, 'heading becomes programmatically focusable');
  assert.equal(heading.calls.length, 1);

  const alreadyFocusable = fakeFocusable({ tabIndex: 0 });
  assert.equal(focusAfterChannelSwitch(fakeDoc({ heading: alreadyFocusable }), true), 'heading');
  assert.equal(alreadyFocusable.tabIndex, 0, 'an already focusable heading is left alone');

  const heading2 = fakeFocusable();
  assert.equal(focusAfterChannelSwitch(fakeDoc({ heading: heading2 }), true), 'heading');
  assert.equal(heading2.calls.length, 1);
});

test('background switches never steal focus', () => {
  const composer = fakeFocusable();
  assert.equal(focusAfterChannelSwitch(fakeDoc({ composer }), false), null);
  assert.equal(composer.calls.length, 0);
  assert.equal(focusAfterChannelSwitch(null, true), null);
  assert.equal(focusAfterChannelSwitch(fakeDoc({ composer })), null);
});

// Wiring assertions read only the HEAD-derived mirror, never the shared
// worktree (which other agents are editing concurrently).
const channels = fs.readFileSync(
  new URL('../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url), 'utf8');
const serverList = fs.readFileSync(
  new URL('../../src/js/modules/servers/parts/server-list.js', import.meta.url), 'utf8');

test('selectChannel captures the rail trigger and hands focus off exactly once', () => {
  assert.match(channels, /const fromChannelRail = isRailTrigger\(document\.activeElement\);/);
  assert.match(channels, /focusAfterChannelSwitch\(document, fromChannelRail\);/);
  assert.equal((channels.match(/focusAfterChannelSwitch\(document, fromChannelRail\);/g) || []).length, 1);
});

test('selectServer applies the same hand-off', () => {
  assert.match(serverList, /const fromServerRail = isRailTrigger\(document\.activeElement\);/);
  assert.match(serverList, /focusAfterChannelSwitch\(document, fromServerRail\);/);
  assert.equal((serverList.match(/focusAfterChannelSwitch\(document, fromServerRail\);/g) || []).length, 1);
});
