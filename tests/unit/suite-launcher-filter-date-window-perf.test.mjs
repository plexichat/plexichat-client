// Scalar regression for the launcher per-row date-window lookup hoist.
// `items.filter(item => matchesFilters(item, ...))` evaluates matchesDate()
// once per row; the old body rebuilt this three-entry today/week/month map for
// every item. It is now one lazily built frozen table. Build counts, identity,
// map values and filter decisions only -- no DOM, no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  matchesFilters,
  getDateWindows,
  clearDateWindows,
  dateWindowStats,
} = await import('../../src/js/suite/launcher/filter-bar.js');

const NOW = 1800000000000;
const itemAt = (ms) => ({ id: 'x', updated_at: ms });

test('date-window lookup is built once across many per-row filter calls', () => {
  clearDateWindows();
  assert.equal(dateWindowStats.builds, 0);
  const first = getDateWindows();
  assert.equal(dateWindowStats.builds, 1);
  assert.equal(Object.isFrozen(first), true);

  const filters = { date: 'week', owner: '', type: '', collection: '', pinned: false };
  for (let i = 0; i < 5000; i += 1) {
    matchesFilters(itemAt(NOW - i * 1000), filters, NOW);
  }
  assert.equal(dateWindowStats.builds, 1,
    '5000 per-row date matches must not rebuild the lookup map');
  assert.equal(Object.is(getDateWindows(), first), true,
    'all rows share the same frozen lookup instance');
});

test('shared lookup keeps the original today/week/month semantics', () => {
  clearDateWindows();
  const windows = getDateWindows();
  assert.deepEqual(
    { today: windows.today, week: windows.week, month: windows.month },
    { today: 86400000, week: 604800000, month: 2592000000 },
  );

  const DAY = 86400000;
  const base = { owner: '', type: '', collection: '', pinned: false };
  for (const [range, span] of [['today', DAY], ['week', 7 * DAY], ['month', 30 * DAY]]) {
    assert.equal(matchesFilters(itemAt(NOW - span / 2), { ...base, date: range }, NOW), true,
      `${range} includes a recent row`);
    assert.equal(matchesFilters(itemAt(NOW - span * 2), { ...base, date: range }, NOW), false,
      `${range} excludes an old row`);
  }
  assert.equal(matchesFilters(itemAt(0), { ...base, date: 'any' }, NOW), true);
  assert.equal(dateWindowStats.builds, 1);
  clearDateWindows();
});
