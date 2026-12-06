import test from 'node:test';
import assert from 'node:assert/strict';

import {
  touchRecent,
  recencyRank,
  recencyWeight,
  pruneRecent,
  recentIds,
} from '../../src/js/plexiscript/recent-files.js';
import {
  RECENCY_BONUS,
  rankQuickOpen,
  matchBadge,
  rankedFiles,
} from '../../src/js/plexiscript/quick-open-rank.js';

const FILES = [
  { id: 'a', name: 'app.js' },
  { id: 'b', name: 'app-utils.js' },
  { id: 'c', name: 'README.md' },
];
const NOW = 1_000_000;

test('touchRecent moves an id to the front, dedupes and bounds the list', () => {
  let history = touchRecent([], 'a', NOW);
  history = touchRecent(history, 'b', NOW + 1);
  history = touchRecent(history, 'a', NOW + 2);
  assert.deepEqual(recentIds(history), ['a', 'b']);
  assert.equal(recencyRank(history, 'a'), 0);
  assert.equal(recencyRank(history, 'b'), 1);
  assert.equal(recencyRank(history, 'c'), -1);
  for (let i = 0; i < 40; i++) history = touchRecent(history, 'f' + i, NOW + i);
  assert.ok(history.length <= 30);
});

test('recencyWeight decays with age and rank, and is zero for unknown files', () => {
  const history = [
    { id: 'a', ts: NOW },
    { id: 'b', ts: NOW - 60_000 },
  ];
  const wA = recencyWeight(history, 'a', NOW, 600_000);
  const wB = recencyWeight(history, 'b', NOW, 600_000);
  assert.ok(wA > wB, 'newer file weighs more');
  assert.ok(wB > 0);
  assert.equal(recencyWeight(history, 'c', NOW, 600_000), 0);
  assert.ok(recencyWeight(history, 'a', NOW + 3_600_000, 600_000) < wA, 'decays over time');
  assert.equal(recencyWeight(history, 'a', NOW, 0), 1, 'rank-0 file at zero age has full weight');
});

test('pruneRecent drops entries older than the max age', () => {
  const history = [
    { id: 'fresh', ts: NOW },
    { id: 'stale', ts: NOW - 100_000 },
  ];
  assert.deepEqual(recentIds(pruneRecent(history, NOW, 50_000)), ['fresh']);
});

test('rankQuickOpen ranks purely by fuzzy score without history', () => {
  const out = rankQuickOpen('app', FILES, [], { now: NOW, limit: 10 });
  assert.equal(out[0].file.id, 'a', 'exact prefix wins');
  assert.equal(out[1].file.id, 'b');
  assert.equal(out[2], undefined, 'README does not match "app"');
});

test('recency promotes a close fuzzy match above an otherwise-higher one', () => {
  const history = [{ id: 'b', ts: NOW }];
  const out = rankQuickOpen('app', FILES, history, { now: NOW, limit: 10 });
  assert.equal(out[0].file.id, 'b', 'recent app-utils.js floats above app.js');
  assert.ok(out[0].recency > 0);
  assert.equal(out[1].file.id, 'a');
});

test('an otherwise-equal match is promoted by recency when the bonus is large', () => {
  const history = [{ id: 'b', ts: NOW }];
  const ranked = rankQuickOpen('app', FILES, history, {
    now: NOW,
    recencyBonus: RECENCY_BONUS * 100,
  });
  assert.equal(ranked[0].file.id, 'b');
});

test('rankQuickOpen respects limit and excludes non-matches', () => {
  assert.equal(rankQuickOpen('app', FILES, [], { limit: 2 }).length, 2);
  assert.ok(!rankQuickOpen('app', FILES, [], {}).some((e) => e.file.id === 'c'));
  assert.deepEqual(rankQuickOpen('zzz', FILES, [], {}), []);
});

test('matchBadge and rankedFiles expose UI-friendly values', () => {
  const history = [{ id: 'a', ts: NOW }];
  const ranked = rankQuickOpen('', FILES, history, { now: NOW });
  assert.equal(matchBadge(ranked[0]), 'recent');
  assert.equal(matchBadge(ranked[1]), '');
  assert.deepEqual(rankedFiles('app', FILES, [], {}).map((f) => f.id), ['a', 'b']);
});
