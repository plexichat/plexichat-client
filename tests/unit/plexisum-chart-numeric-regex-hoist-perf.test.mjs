// Scalar regression for the PlexiSum chart per-row numeric-cleanup regex hoist.
// _barChart/_lineChart/_pieChart parse every data row on each render; each row
// used to allocate a fresh `/[$,\s%]/g` scrubber. It is now one lazily built
// shared regex whose lastIndex is reset on access. Build counts, identity,
// flags and rendered-output equality only -- no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  ChartEngine,
  getNumericCleanupRegex,
  clearNumericCleanupRegex,
  numericCleanupRegexStats,
} = await import('../../src/js/suite/apps/plexisum/charts.js');

const PLAIN = [['Quarter', 'Revenue'], ['Q1', '1200'], ['Q2', '2350'], ['Q3', '3400']];
const DECORATED = [['Quarter', 'Revenue'], ['Q1', '1200'], ['Q2', '$2,350'], ['Q3', '3,400 %']];

test('numeric cleanup regex is built once across thousands of chart renders', () => {
  clearNumericCleanupRegex();
  assert.equal(numericCleanupRegexStats.builds, 0);
  const first = getNumericCleanupRegex();
  assert.equal(numericCleanupRegexStats.builds, 1);
  assert.equal(first.global, true);
  assert.equal(first.lastIndex, 0);

  const engine = new ChartEngine();
  for (let i = 0; i < 2000; i += 1) {
    engine.create(PLAIN, { type: 'bar' });
    engine.create(DECORATED, { type: 'line' });
    engine.create(DECORATED, { type: 'pie' });
  }
  assert.equal(numericCleanupRegexStats.builds, 1,
    '6000 chart renders must not rebuild the per-row /g scrubber');
  assert.equal(Object.is(getNumericCleanupRegex(), first), true);
});

test('shared scrubber parses decorated values and tolerates a dirty lastIndex', () => {
  clearNumericCleanupRegex();
  const engine = new ChartEngine();
  for (const type of ['bar', 'line', 'pie']) {
    assert.equal(
      engine.create(PLAIN, { type }),
      engine.create(DECORATED, { type }),
      `${type} chart must strip currency/grouping/percent before parseFloat`,
    );
  }

  const re = getNumericCleanupRegex();
  assert.ok(re.exec('$2,350'), 'shared global matcher still matches');
  assert.notEqual(re.lastIndex, 0, 'direct exec advances lastIndex');
  assert.equal(
    engine.create(DECORATED, { type: 'bar' }),
    engine.create(PLAIN, { type: 'bar' }),
    'scrub is unaffected by a dirty lastIndex',
  );
  assert.equal(re.lastIndex, 0, 'getter reset shared matcher before use');
  assert.equal(numericCleanupRegexStats.builds, 1);
});
