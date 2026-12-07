// Scalar regression for the PlexiSum dependency-impact regex hoist.
// estimateDependencyImpact() scans every formula cell against every changed
// column; it used to compile a fresh RegExp for each (cell × change) pair.
// The matcher is now compiled once per column letter and shared through a
// bounded cache. Build counts, identity, flags and pure output only -- no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  COLUMN_REF_REGEX_CACHE_LIMIT,
  estimateDependencyImpact,
  getColumnRefRegex,
  clearColumnRefRegexes,
  columnRefRegexStats,
} = await import('../../src/js/suite/apps/plexisum/diff-engine.js');

const MAX_COLUMNS = 16384;
const cellKey = (row, col) => row * MAX_COLUMNS + col;

function formulaCells() {
  const cells = new Map();
  // 200 formula cells referencing the same three columns over and over.
  for (let i = 0; i < 200; i += 1) {
    cells.set(cellKey(i, 1), { formula: `=A${i + 1}+B${i + 1}+C${i + 1}` });
  }
  cells.set(cellKey(999, 9), { value: 42 }); // no formula
  return cells;
}

const CHANGES = [
  { row: 0, col: 0 }, // A
  { row: 1, col: 1 }, // B
  { row: 2, col: 2 }, // C
];

test('one regex per changed column across many dependency scans', () => {
  clearColumnRefRegexes();
  assert.equal(columnRefRegexStats().builds, 0, 'cache starts empty');

  const cells = formulaCells();
  for (let i = 0; i < 50; i += 1) {
    const affected = estimateDependencyImpact(cells, CHANGES);
    assert.equal(affected.has(cellKey(0, 0)), true, 'changed cells retained');
  }
  // The old code built 200 * 3 * 50 = 30000 regexes. The hoist builds at
  // most one per distinct column letter (A, B, C).
  const builds = columnRefRegexStats().builds;
  assert.equal(builds <= CHANGES.length, true, `expected <=${CHANGES.length} builds, got ${builds}`);
  assert.equal(builds > 0, true, 'matchers were actually compiled and cached');
});

test('cached matcher identity, flags and statelessness', () => {
  clearColumnRefRegexes();
  const first = getColumnRefRegex('A');
  const again = getColumnRefRegex('A');
  assert.equal(Object.is(first, again), true, 'same letter reuses the exact regex object');
  assert.equal(first.global, false, 'no /g flag: no lastIndex leaks across cells');
  assert.equal(first.ignoreCase, true, 'case-insensitive matching preserved');
  assert.equal(first.test('A1'), true);
  assert.equal(first.test('$A$12'), true);
  assert.equal(first.test('B1'), false);
  assert.equal(columnRefRegexStats().builds, 1, 'one build for repeated lookups');
});

test('dependency-impact output is unchanged by the hoist', () => {
  clearColumnRefRegexes();
  const cells = new Map([
    [cellKey(1, 1), { formula: '=A1+B2' }],
    [cellKey(2, 1), { formula: '=C3+D4' }],
    [cellKey(3, 1), { formula: '=$A$5' }],
    [cellKey(4, 1), { value: 10 }],
  ]);
  const changed = { row: 7, col: 0 }; // column A
  const affected = estimateDependencyImpact(cells, [changed]);

  assert.equal(affected.has(cellKey(changed.row, changed.col)), true, 'changed cell included');
  assert.equal(affected.has(cellKey(1, 1)), true, 'A1 formula affected');
  assert.equal(affected.has(cellKey(3, 1)), true, 'absolute $A$5 affected');
  assert.equal(affected.has(cellKey(2, 1)), false, 'C3+D4 not referenced by column A');
  assert.equal(affected.has(cellKey(4, 1)), false, 'non-formula cell untouched');

  // A repeated scan with a different column reuses the cache, and the result
  // must reflect the new column only.
  const affectedC = estimateDependencyImpact(cells, [{ row: 8, col: 2 }]);
  assert.equal(affectedC.has(cellKey(2, 1)), true, 'C3+D4 affected by column C');
  assert.equal(affectedC.has(cellKey(1, 1)), false, 'A1 not affected by column C');
});

test('cache is bounded and clear resets build state', () => {
  clearColumnRefRegexes();
  for (let i = 0; i < COLUMN_REF_REGEX_CACHE_LIMIT + 20; i += 1) {
    getColumnRefRegex(`Z${i}`);
  }
  const stats = columnRefRegexStats();
  assert.equal(stats.size <= stats.limit, true, 'never exceeds the configured bound');
  assert.equal(stats.size === stats.limit, true, 'fills up to the bound');
  assert.equal(stats.limit > 0, true, 'positive bound');

  clearColumnRefRegexes();
  const after = columnRefRegexStats();
  assert.equal(after.builds, 0, 'build count reset');
  assert.equal(after.size, 0, 'cache emptied');
});
