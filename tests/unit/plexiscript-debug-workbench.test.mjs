import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeLine,
  hasBreakpoint,
  addBreakpoint,
  removeBreakpoint,
  toggleBreakpoint,
  sortedBreakpoints,
  breakpointSummary,
  breakpointGlyph,
  gutterRows,
  lineFromGutterOffset,
  nextBreakpoint,
} from '../../src/js/plexiscript/breakpoints.js';
import {
  STEP_MODE,
  normalizeFrame,
  framesForDisplay,
  topFrame,
  frameAtDisplayIndex,
  stackDepth,
  selectFrame,
  canStep,
  stepLabel,
  applyStep,
} from '../../src/js/plexiscript/callstack.js';
import {
  MAX_WATCHES,
  evaluateWatch,
  formatValue,
  addWatch,
  removeWatch,
  evaluateWatchList,
} from '../../src/js/plexiscript/watch-expr.js';

// ---- breakpoints.js ----

test('normalizeLine rejects non-positive and non-finite values', () => {
  assert.equal(normalizeLine('3.8'), 3);
  assert.equal(normalizeLine(0), null);
  assert.equal(normalizeLine(-2), null);
  assert.equal(normalizeLine('abc'), null);
});

test('add/remove/toggle keep breakpoints unique and ascending', () => {
  let lines = addBreakpoint([], 5);
  lines = addBreakpoint(lines, 2);
  lines = addBreakpoint(lines, 5);
  assert.deepEqual(lines, [2, 5]);
  assert.ok(!hasBreakpoint(lines, 4));

  const toggledOff = toggleBreakpoint(lines, 2);
  assert.equal(toggledOff.added, false);
  assert.deepEqual(toggledOff.lines, [5]);
  const toggledOn = toggleBreakpoint(lines, 7);
  assert.equal(toggledOn.added, true);
  assert.deepEqual(toggledOn.lines, [2, 5, 7]);
  assert.deepEqual(removeBreakpoint(lines, 99), [2, 5]);
});

test('sortedBreakpoints and breakpointSummary ignore junk entries', () => {
  assert.deepEqual(sortedBreakpoints([9, 2, 'x', 2, null]), [2, 9]);
  assert.equal(breakpointSummary([4]), '1 breakpoint');
  assert.equal(breakpointSummary([4, 8]), '2 breakpoints');
  assert.equal(breakpointGlyph([4], 4), '\u25cf');
  assert.equal(breakpointGlyph([4], 5), '');
});

test('gutterRows marks breakpoint and current lines', () => {
  const rows = gutterRows(4, [2], 2);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].line, 1);
  assert.deepEqual(
    rows.map((r) => r.breakpoint),
    [false, true, false, false]
  );
  assert.equal(rows[1].current, true);
  assert.equal(rows[1].glyph, '\u25cf');
});

test('lineFromGutterOffset maps pixels to 1-based lines', () => {
  assert.equal(lineFromGutterOffset(0, 20, 0), 1);
  assert.equal(lineFromGutterOffset(25, 20, 5), 2);
  assert.equal(lineFromGutterOffset(100, 20, 0), 6);
});

test('nextBreakpoint finds the nearest line and wraps', () => {
  const lines = [3, 9, 15];
  assert.equal(nextBreakpoint(lines, 5, 1), 9);
  assert.equal(nextBreakpoint(lines, 5, -1), 3);
  assert.equal(nextBreakpoint(lines, 20, 1), 3, 'wraps to first');
  assert.equal(nextBreakpoint([], 1, 1), null);
});

// ---- callstack.js ----

const STACK = [
  { name: 'inner', line: 12, depth: 2 },
  { name: 'outer', line: 4, depth: 1 },
];

test('normalizeFrame drops malformed frames and supplies defaults', () => {
  assert.equal(normalizeFrame(null), null);
  assert.equal(normalizeFrame({ name: 'x' }), null);
  assert.deepEqual(normalizeFrame({ name: 'x', line: 3 }), { name: 'x', line: 3, depth: 0 });
});

test('framesForDisplay reverses to outermost-first', () => {
  const frames = framesForDisplay(STACK);
  assert.equal(frames.length, 2);
  assert.equal(frames[0].name, 'outer');
  assert.equal(frames[1].name, 'inner');
  assert.equal(topFrame(STACK).name, 'inner');
  assert.equal(stackDepth(STACK), 2);
});

test('frameAtDisplayIndex and selectFrame resolve the highlighted line', () => {
  assert.equal(frameAtDisplayIndex(STACK, 0).name, 'outer');
  assert.equal(frameAtDisplayIndex(STACK, 9), null);
  assert.equal(frameAtDisplayIndex(STACK, -1), null);
  const picked = selectFrame(STACK, 1);
  assert.equal(picked.line, 12);
  assert.match(picked.label, /inner\(\)/);
});

test('canStep and applyStep respect the paused state', () => {
  assert.equal(canStep(null), false);
  assert.equal(canStep({ paused: false }), false);
  assert.equal(canStep({ paused: true }), true);
  assert.equal(stepLabel(STEP_MODE.INTO), 'Step into');
  assert.equal(stepLabel(STEP_MODE.RESUME), 'Resume');
  const applied = applyStep({ paused: true, depth: 2 }, STEP_MODE.OVER);
  assert.deepEqual(applied, { mode: STEP_MODE.OVER, depth: 2, paused: false, log: 'Step over' });
  assert.equal(applyStep({ paused: false }, STEP_MODE.INTO), null);
});

// ---- watch-expr.js ----

const VARS = { x: 3, y: 4, name: 'ada', user: { age: 36 }, items: [1, 2, 3] };

test('evaluateWatch handles paths, literals and operators without eval', () => {
  assert.deepEqual(evaluateWatch('user.age', VARS), { ok: true, value: 36 });
  assert.deepEqual(evaluateWatch('x + y', VARS), { ok: true, value: 7 });
  assert.deepEqual(evaluateWatch('x * (y - 1)', VARS), { ok: true, value: 9 });
  assert.deepEqual(evaluateWatch('x > y', VARS), { ok: true, value: false });
  assert.deepEqual(evaluateWatch('name', VARS), { ok: true, value: 'ada' });
  assert.deepEqual(evaluateWatch('missing', VARS), { ok: false, error: 'missing is not defined' });
  assert.deepEqual(evaluateWatch('x / 0', VARS), { ok: false, error: 'Division by zero' });
  assert.equal(evaluateWatch('window.location', VARS).ok, false, 'no global access');
});

test('formatValue renders primitives and objects predictably', () => {
  assert.equal(formatValue(undefined), 'undefined');
  assert.equal(formatValue(null), 'null');
  assert.equal(formatValue('hi'), '"hi"');
  assert.equal(formatValue([1, 2]), '[1,2]');
  assert.equal(formatValue(7), '7');
});

test('addWatch is unique/bounded and removeWatch removes exactly one expression', () => {
  let list = addWatch([], ' x ');
  list = addWatch(list, 'x');
  assert.deepEqual(list, ['x']);
  list = addWatch(list, '');
  assert.deepEqual(list, ['x']);
  for (let i = 0; i < MAX_WATCHES + 10; i++) list = addWatch(list, 'e' + i);
  assert.equal(list.length, MAX_WATCHES);
  list = removeWatch(list, 'e0');
  assert.ok(!list.includes('e0'));
});

test('evaluateWatchList reports per-expression values and errors', () => {
  const results = evaluateWatchList(['x + y', 'nope'], VARS);
  assert.equal(results[0].ok, true);
  assert.equal(results[0].display, '7');
  assert.equal(results[1].ok, false);
  assert.match(results[1].display, /not defined/);
});
