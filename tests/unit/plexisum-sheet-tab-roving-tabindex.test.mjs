// grid.js sheet tabs: renderSheetTabs() rebuilt every tab as a native <button>
// with aria-selected but no tabindex (N tab stops), and the click selection
// path re-rendered without moving the Tab stop to the active sheet. Plain-stub
// scalar/attribute assertions -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  sheetTabTabIndex,
  applySheetTabTabindex,
} from '../../src/js/suite/apps/plexisum/workspace/sheet-tab-roving-tabindex.js';

const tabs = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, tab) => n + (tab.tabIndex === 0 ? 1 : 0), 0);

test('sheetTabTabIndex derives from the active flag', () => {
  assert.equal(sheetTabTabIndex(true), 0);
  assert.equal(sheetTabTabIndex(false), -1);
});

test('render path: exactly one tab stop on the active sheet tab', () => {
  const list = tabs(3);
  assert.equal(applySheetTabTabindex(list, 1), 1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[1].tabIndex, 0);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, -1);
  assert.equal(applySheetTabTabindex([], 0), -1);
});

test('selection path: tab stop re-derived when the active sheet changes', () => {
  const list = tabs(4);
  applySheetTabTabindex(list, 0);
  assert.equal(list[0].tabIndex, 0);
  applySheetTabTabindex(list, 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
  applySheetTabTabindex(list, 9);
  assert.equal(list[0].tabIndex, 0, 'out-of-range -> first tab');
  applySheetTabTabindex(list, -1);
  assert.equal(list[0].tabIndex, 0, 'no active -> first tab');
});

test('grid.js derives tabIndex on both render and selection paths', () => {
  const src = readFileSync(fileURLToPath(new URL(
    '../../src/js/suite/apps/plexisum/workspace/grid.js', import.meta.url)), 'utf8');
  assert.equal(src.includes(
    "import { sheetTabTabIndex, applySheetTabTabindex } from './sheet-tab-roving-tabindex.js';"), true);
  assert.equal(src.includes('tab.tabIndex = sheetTabTabIndex(isActive);'), true);
  assert.equal(src.split('applySheetTabTabindex(').length - 1, 2,
    'render + selection call sites');
});
