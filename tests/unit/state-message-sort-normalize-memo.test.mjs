/**
 * Regression + perf guard for the message-cache sort.
 *
 * `getCachedMessages` used to sort with
 *   `sort((a, b) => normalizeCreatedAt(a.created_at) - normalizeCreatedAt(b.created_at))`
 * which calls the normalizer (and, for string timestamps, `Date.parse`) O(n log
 * n) times per cache load. The decorated helper normalizes each row once — a
 * per-call cache bounded by the batch size, discarded on return — so nothing
 * can leak between users/accounts or go stale when a new batch arrives.
 */
/* global process */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCreatedAt,
  sortByNormalizedCreatedAt,
} from '../../src/js/state-helpers.js';

function rows(n) {
  // Descending numeric timestamps plus string timestamps: the sort must
  // normalize both shapes and return ascending order.
  return Array.from({ length: n }, (_, i) => ({
    id: `m${i}`,
    created_at: i % 2 ? String(n - i) : n - i,
  }));
}

test('sorts by normalized created_at without mutating the input batch', () => {
  const input = [
    { id: 'c', created_at: '3000' },
    { id: 'a', created_at: 1000 },
    { id: 'b', created_at: 2000 },
    { id: 'bad', created_at: undefined },
  ];
  const originalOrder = input.map((r) => r.id);
  const out = sortByNormalizedCreatedAt(input);
  // '3000' is parsed as a year by Date.parse (far future); the malformed row
  // falls back to Date.now(), which sits between the numeric ms values and it.
  assert.deepEqual(out.map((r) => r.id), ['a', 'b', 'bad', 'c']);
  assert.deepEqual(input.map((r) => r.id), originalOrder, 'source array untouched');
  assert.notEqual(out, input, 'a new array is returned');
});

test('normalizes each row exactly once, not O(n log n) times', () => {
  const batch = rows(512);
  let calls = 0;
  const counted = (value) => { calls += 1; return normalizeCreatedAt(value); };
  sortByNormalizedCreatedAt(batch, counted);
  assert.equal(calls, batch.length,
    `expected ${batch.length} normalizations, got ${calls}`);

  // The old comparator's call count for the same input, for contrast.
  let naive = 0;
  const copy = batch.slice();
  copy.sort((a, b) => {
    naive += 2;
    return normalizeCreatedAt(a.created_at) - normalizeCreatedAt(b.created_at);
  });
  assert.ok(naive > calls * 4,
    `naive comparator (${naive}) should call far more than the decorated sort (${calls})`);
});

test('no cross-call cache: a reused row re-sorts with its new timestamp', () => {
  const shared = { id: 'shared', created_at: 1 };
  const low = { id: 'low', created_at: 0 };
  const high = { id: 'high', created_at: 9 };
  shared.created_at = 0;
  assert.deepEqual(
    sortByNormalizedCreatedAt([shared, high]).map((r) => r.id),
    ['shared', 'high'],
  );
  // Same object identity, different batch value -> different result. A shared
  // module-level memo would still carry the old normalization here.
  shared.created_at = 10;
  assert.deepEqual(
    sortByNormalizedCreatedAt([shared, high, low]).map((r) => r.id),
    ['low', 'high', 'shared'],
  );
});

test('before/after: decorated sort avoids redundant Date.parse work', (t) => {
  const batch = rows(600);
  const spaced = batch.map((r) => ({ ...r, created_at: `2024-01-01T00:${String(r.created_at % 60).padStart(2, '0')}:00Z` }));

  let h = process.hrtime.bigint();
  const naive = spaced.slice();
  naive.sort((a, b) => normalizeCreatedAt(a.created_at) - normalizeCreatedAt(b.created_at));
  const beforeMs = Number(process.hrtime.bigint() - h) / 1e6;

  h = process.hrtime.bigint();
  const after = sortByNormalizedCreatedAt(spaced);
  const afterMs = Number(process.hrtime.bigint() - h) / 1e6;

  t.diagnostic(`cache sort: before ${beforeMs.toFixed(2)}ms, after ${afterMs.toFixed(2)}ms`);
  assert.deepEqual(after.map((r) => r.id), naive.map((r) => r.id), 'same order');
  assert.ok(afterMs <= beforeMs,
    `decorated sort (${afterMs.toFixed(2)}ms) should not be slower than naive (${beforeMs.toFixed(2)}ms)`);
});
