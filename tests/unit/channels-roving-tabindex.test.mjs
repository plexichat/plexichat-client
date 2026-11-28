// channels.js channel-list renderer: createChannelItem() gave every
// .channel-item tabIndex 0 (N tab stops) and selectChannel() moved the .active
// class without re-deriving the tab stop. Plain-stub scalar/attribute
// assertions -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  channelItemTabIndex,
  applyChannelItemTabindex,
} from '../../src/js/modules/servers/channels-roving-tabindex.js';

const rows = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, r) => n + (r.tabIndex === 0 ? 1 : 0), 0);

test('channelItemTabIndex derives from the active flag', () => {
  assert.equal(channelItemTabIndex(true), 0);
  assert.equal(channelItemTabIndex(false), -1);
});

test('render path: exactly one tab stop on the active row', () => {
  const list = rows(5);
  assert.equal(applyChannelItemTabindex(list, 3), 3);
  assert.equal(tabStops(list), 1);
  assert.equal(list[3].tabIndex, 0);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[4].tabIndex, -1);
  assert.equal(applyChannelItemTabindex([], 0), -1);
});

test('selection path: tab stop re-derived when active moves', () => {
  const list = rows(4);
  applyChannelItemTabindex(list, 0);
  assert.equal(list[0].tabIndex, 0);
  applyChannelItemTabindex(list, 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
  applyChannelItemTabindex(list, 9);
  assert.equal(list[0].tabIndex, 0, 'out-of-range -> first row');
  applyChannelItemTabindex(list, -1);
  assert.equal(list[0].tabIndex, 0, 'no active -> first row');
});

test('channels.js derives tabIndex on both render and selection paths', () => {
  const src = readFileSync(fileURLToPath(new URL(
    '../../src/js/modules/servers/channels.js', import.meta.url)), 'utf8');
  assert.equal(src.includes(
    "import { applyChannelItemTabindex, channelItemTabIndex } from './channels-roving-tabindex.js';"), true);
  assert.equal(src.includes('item.tabIndex = channelItemTabIndex('), true);
  assert.equal(src.includes('item.tabIndex = 0;'), false);
  assert.equal(src.split('applyChannelItemTabindex(channelRows, activeIndex);').length - 1, 2);
});
