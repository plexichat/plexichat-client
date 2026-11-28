// UX-148 regression: renderThreadsList() stamped tabindex="0" on every
// windowed thread row (BoundedList only re-derives role="option" stops), and
// openThread() moved the active id without re-deriving the stop. Plain-stub
// scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  threadItemTabIndex,
  threadTabStop,
  setThreadListTabStops,
} from '../../src/js/features/thread-roving-tabindex.js';

const rows = (ids) => ids.map((id) => ({ dataset: { threadId: String(id) }, tabIndex: 0 }));
const tabStops = (list) => list.reduce((n, row) => n + (row.tabIndex === 0 ? 1 : 0), 0);

test('threadItemTabIndex derives the sole stop from the active flag', () => {
  assert.equal(threadItemTabIndex(true), 0);
  assert.equal(threadItemTabIndex(false), -1);
  assert.equal(threadItemTabIndex(undefined), -1);
});

test('render gives exactly one stop, on the active thread', () => {
  const list = rows([10, 11, 12]);
  assert.equal(setThreadListTabStops(list, 11), 1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[1].tabIndex, 0);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, -1);
});

test('a selection change re-derives the stop instead of leaving stale stops', () => {
  const list = rows([10, 11, 12]);
  setThreadListTabStops(list, 10);
  assert.equal(tabStops(list), 1);
  assert.equal(setThreadListTabStops(list, 12), 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
  assert.equal(setThreadListTabStops(list, 11), 1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[1].tabIndex, 0);
  assert.equal(list[2].tabIndex, -1);
});

test('empty list and off-screen active never leave zero or many stops', () => {
  assert.equal(setThreadListTabStops([], 3), -1);
  const list = rows([1, 2, 3]);
  assert.equal(threadTabStop(list, 99), 0);
  assert.equal(setThreadListTabStops(list, 99), 0);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
});

test('thread.js wires the helper into both render and selection paths', () => {
  const src = readFileSync(new URL(
    '../../src/js/features/thread.js', import.meta.url), 'utf8');
  assert.equal(src.includes(
    "import { threadItemTabIndex, setThreadListTabStops } from './thread-roving-tabindex.js';"), true,
    'helper is imported');
  assert.equal(src.includes(
    'row.tabIndex = threadItemTabIndex(String(t.id) === String(_activeThreadId));'), true,
    'render path derives the row stop from its active flag');
  assert.equal((src.match(/setThreadListTabStops\(/g) || []).length, 2,
    'render window and selection change both re-derive the stop');
  assert.equal(src.includes('_activeThreadId = String(threadId);'), true,
    'selection path updates the active thread id');
  assert.equal(src.includes(
    'role="button" tabindex="0" aria-label="Open thread'), false,
    'no longer one Tab stop per thread row');
});
