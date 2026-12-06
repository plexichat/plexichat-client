// UX-109 regression: the channel sidebar rebuilt every channel row with
// tabIndex 0 (N tab stops), and selectChannel() moved the .active class
// without re-deriving the tab stop. Pure-stub scalar/attribute assertions
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  channelTabStop,
  applyChannelRovingTabindex,
} from '../../src/js/modules/servers/parts/channel-roving-tabindex.js';

const rows = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, r) => n + (r.tabIndex === 0 ? 1 : 0), 0);

test('channelTabStop derives the sole tab stop from the active index', () => {
  assert.equal(channelTabStop(5, 3), 3);
  assert.equal(channelTabStop(5, -1), 0, 'nothing active yet -> first row');
  assert.equal(channelTabStop(5, 9), 0, 'out-of-range index -> first row');
  assert.equal(channelTabStop(0, 0), -1, 'empty group has no tab stop');
});

test('render gives exactly one tab stop from the active flag', () => {
  const list = rows(6);
  assert.equal(applyChannelRovingTabindex(list, 4), 4);
  assert.equal(tabStops(list), 1);
  assert.equal(list[4].tabIndex, 0);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[5].tabIndex, -1);
});

test('a selection change re-derives the single tab stop', () => {
  const list = rows(4);
  assert.equal(applyChannelRovingTabindex(list, 0), 0);
  assert.equal(tabStops(list), 1);
  applyChannelRovingTabindex(list, 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
  applyChannelRovingTabindex(list, -1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
});

test('channel sidebar wires the helper into render and selectChannel', () => {
  const rail = readFileSync(new URL(
    '../../src/js/modules/servers/parts/server-list.js', import.meta.url), 'utf8');
  const select = readFileSync(new URL(
    '../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url), 'utf8');
  assert.equal(rail.includes(
    "import { applyChannelRovingTabindex } from './channel-roving-tabindex.js';"), true);
  assert.equal(rail.includes('applyChannelRovingTabindex(channelRows, activeIndex);'), true);
  assert.equal(rail.includes('item.tabIndex = 0;'), false,
    'no longer one tab stop per channel row');
  assert.equal(select.includes(
    "import { applyChannelRovingTabindex } from './channel-roving-tabindex.js';"), true);
  assert.equal(select.includes('applyChannelRovingTabindex(channelRows,'), true,
    'selection path re-derives the tab stop');
});
