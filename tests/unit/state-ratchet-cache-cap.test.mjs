// The ratchet interval cache is keyed by channel/server-controlled IDs. An
// unbounded Map lets a user who joins many channels (or a hostile server that
// streams channel IDs) grow it without limit. Verify it is bounded and that
// the least-recently-used entry is the one evicted.
import test from 'node:test';
import assert from 'node:assert/strict';

const { ratchetIntervalCache, RATCHET_INTERVAL_CACHE_CAP } = await import(
  '../../src/js/state/ratchet.js'
);

test('ratchet interval cache is bounded and evicts least-recently-used keys', () => {
  ratchetIntervalCache.clear();
  for (let i = 0; i < RATCHET_INTERVAL_CACHE_CAP + 20; i += 1) {
    ratchetIntervalCache.set(`channel-${i}`, { interval: i });
  }
  assert.equal(ratchetIntervalCache.size, RATCHET_INTERVAL_CACHE_CAP);
  assert.equal(ratchetIntervalCache.get('channel-0'), null, 'oldest entry evicted');
  assert.equal(ratchetIntervalCache.get('channel-19'), null);
  assert.deepEqual(
    ratchetIntervalCache.get(`channel-${RATCHET_INTERVAL_CACHE_CAP + 19}`),
    { interval: RATCHET_INTERVAL_CACHE_CAP + 19 },
    'newest entry retained',
  );
});

test('a cache hit refreshes recency so hot channels survive eviction', () => {
  ratchetIntervalCache.clear();
  ratchetIntervalCache.set('hot', { interval: 'hot' });
  for (let i = 0; i < RATCHET_INTERVAL_CACHE_CAP; i += 1) {
    ratchetIntervalCache.set(`cold-${i}`, { interval: i });
    if (i === 0) assert.deepEqual(ratchetIntervalCache.get('hot'), { interval: 'hot' });
  }
  assert.equal(ratchetIntervalCache.size, RATCHET_INTERVAL_CACHE_CAP);
  assert.deepEqual(ratchetIntervalCache.get('hot'), { interval: 'hot' }, 'recently read key retained');
  assert.equal(ratchetIntervalCache.get('cold-0'), null, 'cold key evicted instead');
});

test('set/delete/clear and invalid keys stay safe', () => {
  ratchetIntervalCache.clear();
  ratchetIntervalCache.set('', { interval: 1 });
  ratchetIntervalCache.set(null, { interval: 2 });
  assert.equal(ratchetIntervalCache.size, 0);
  assert.equal(ratchetIntervalCache.get(''), null);
  ratchetIntervalCache.set('x', { interval: 3 });
  ratchetIntervalCache.delete('x');
  assert.equal(ratchetIntervalCache.size, 0);
  ratchetIntervalCache.set('y', { interval: 4 });
  ratchetIntervalCache.clear();
  assert.equal(ratchetIntervalCache.size, 0);
});
