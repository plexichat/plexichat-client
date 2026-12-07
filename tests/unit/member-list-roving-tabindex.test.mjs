// UX-145 regression: createMemberItem() set tabIndex = 0 on every row of the
// windowed member roster, and BoundedList only re-derives stops for
// role="option" rows -- a re-render or selection change left N tab stops.
// Plain-stub scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  memberItemTabIndex,
  setMemberListTabStops,
} from '../../src/js/ui/member-list-tabindex.js';

const rows = (n) => Array.from({ length: n }, () => ({ tabIndex: 0 }));
const tabStops = (list) => list.reduce((n, row) => n + (row.tabIndex === 0 ? 1 : 0), 0);

test('memberItemTabIndex derives the sole stop from the active flag', () => {
  assert.equal(memberItemTabIndex(true), 0);
  assert.equal(memberItemTabIndex(false), -1);
  assert.equal(memberItemTabIndex(undefined), -1);
});

test('render gives exactly one tab stop across every row', () => {
  const list = rows(5);
  assert.equal(setMemberListTabStops(list, 0), 0);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
  assert.equal(list[1].tabIndex, -1);
  assert.equal(list[4].tabIndex, -1);
});

test('a selection change re-derives the stop instead of leaving stale stops', () => {
  const list = rows(5);
  setMemberListTabStops(list, 0);
  assert.equal(tabStops(list), 1);
  assert.equal(setMemberListTabStops(list, 3), 3);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[3].tabIndex, 0);
  assert.equal(setMemberListTabStops(list, 1), 1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[1].tabIndex, 0);
  assert.equal(list[3].tabIndex, -1);
});

test('empty roster has no stop and a stale index cannot leave zero', () => {
  assert.equal(setMemberListTabStops([], 3), -1);
  const list = rows(3);
  assert.equal(setMemberListTabStops(list, 99), 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[2].tabIndex, 0);
});

test('members.js wires the helper into both render and selection paths', () => {
  const src = readFileSync(new URL(
    '../../src/js/members.js', import.meta.url), 'utf8');
  assert.equal(src.includes(
    "import {\n    memberItemTabIndex,\n    setMemberListTabStops,\n} from './ui/member-list-tabindex.js';"), true,
    'helper is imported');
  assert.equal(src.includes('rowIndexById.get(row) === activeRowIndex,'), true,
    'render derives the active flag from the retained active member id');
  assert.equal(src.includes('item.tabIndex = memberItemTabIndex(isActive);'), true,
    'render path derives the row tab stop from its active flag');
  assert.equal(src.includes('setMemberListTabStops(rows, activeIndex < 0 ? 0 : activeIndex);'), true,
    'selection path re-derives the single stop');
  assert.equal(src.includes('item.tabIndex = 0;'), false,
    'no longer one Tab stop per member row');
});
