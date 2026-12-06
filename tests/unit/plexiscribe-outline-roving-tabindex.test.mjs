// UX-106 regression: the PlexiScribe document map rebuilt every heading row
// with tabIndex 0 (N tab stops), and setActive() moved the active row without
// re-deriving the tab stop. Pure-stub scalar/attribute assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  outlineTabStop,
  applyOutlineRovingTabindex,
} from '../../src/js/plexiscribe/outline-roving-tabindex.js';

const rows = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, r) => n + (r.tabIndex === 0 ? 1 : 0), 0);

test('outlineTabStop derives the sole tab stop from the active index', () => {
  assert.equal(outlineTabStop(4, 2), 2);
  assert.equal(outlineTabStop(4, -1), 0, 'nothing active yet -> first row');
  assert.equal(outlineTabStop(4, 9), 0, 'out-of-range index -> first row');
  assert.equal(outlineTabStop(0, 0), -1, 'empty group has no tab stop');
});

test('render gives exactly one tab stop from the active flag', () => {
  const list = rows(5);
  const target = applyOutlineRovingTabindex(list, 3);
  assert.equal(target, 3);
  assert.equal(tabStops(list), 1);
  assert.equal(list[3].tabIndex, 0);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[4].tabIndex, -1);
});

test('re-render keeps exactly one tab stop when the active row changes', () => {
  const list = rows(4);
  assert.equal(applyOutlineRovingTabindex(list, 0), 0);
  assert.equal(tabStops(list), 1);
  applyOutlineRovingTabindex(list, 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
  applyOutlineRovingTabindex(list, -1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
});

test('document map wires the helper into both render and setActive', () => {
  const code = readFileSync(
    new URL('../../src/js/plexiscribe/outline.js', import.meta.url), 'utf8');
  assert.equal(code.includes(
    "import { applyOutlineRovingTabindex } from './outline-roving-tabindex.js';"), true);
  assert.equal(code.includes('applyOutlineRovingTabindex(rows, activeIndex);'), true);
  assert.equal(code.includes('applyOutlineRovingTabindex(Array.from(rows), index);'), true);
  assert.equal(code.includes('row.tabIndex = 0;'), false,
    'no longer one tab stop per heading row');
});
