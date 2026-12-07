// Scalar regression for the bounded PlexiRatchet first-hit interval mirror.
//
// channel-ratchet.js keeps a channel-id-keyed `_intervals` Map that is
// consulted BEFORE the identity-scoped, LRU-capped backing cache in
// state/ratchet.js. If that mirror is unbounded, reading many channels (or a
// hostile server streaming channel ids) grows it for the tab's lifetime even
// though the backing cache is capped. Pin the cap and its LRU behaviour only:
// no DOM, no deep diffs, just scalars and attributes.
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../../src/js/channel-ratchet.js');
const { PlexiRatchet, __plexiRatchetInternals } = globalThis;
const { RATCHET_INTERVAL_CACHE_CAP } = await import('../../src/js/state/ratchet.js');

const CAP = __plexiRatchetInternals.RATCHET_MIRROR_CAP;

function makeRatchet() {
  let calls = 0;
  const api = {
    async getChannelRatchet(id) {
      calls += 1;
      const n = Number(String(id).slice(1));
      return { interval: { interval_id: n, start_key: 'k' + id } };
    },
  };
  const ratchet = new PlexiRatchet({ api });
  return { ratchet, get calls() { return calls; } };
}

test('the mirror cap matches the scoped backing cache cap', () => {
  assert.equal(CAP, RATCHET_INTERVAL_CACHE_CAP,
    'first-hit mirror and backing cache must share one bound');
});

test('first-hit ratchet mirror is bounded and evicts the oldest channel', async () => {
  const { ratchet } = makeRatchet();
  for (let i = 0; i < CAP + 20; i += 1) {
    await ratchet.getActiveInterval('c' + i);
  }
  assert.equal(ratchet._intervals.size, CAP, 'mirror must not grow past the cap');
  assert.equal(ratchet._intervals.has('c0'), false, 'oldest channel was evicted');
  assert.equal(ratchet._intervals.has('c' + (CAP + 19)), true,
    'newest channel is retained');
});

test('a hit refreshes recency so a hot channel survives eviction', async () => {
  const { ratchet } = makeRatchet();
  for (let i = 0; i < CAP; i += 1) {
    await ratchet.getActiveInterval('c' + i);
  }
  await ratchet.getActiveInterval('c0'); // promote c0 to MRU after the fill
  await ratchet.getActiveInterval('c' + CAP);
  assert.equal(ratchet._intervals.size, CAP);
  assert.equal(ratchet._intervals.has('c0'), true, 'recently read key retained');
  assert.equal(ratchet._intervals.has('c1'), false, 'cold key evicted instead');
});

test('an evicted interval is refetched, and clear/invalidate still work', async () => {
  const harness = makeRatchet();
  const { ratchet } = harness;
  for (let i = 0; i < CAP + 5; i += 1) {
    await ratchet.getActiveInterval('c' + i);
  }
  const before = harness.calls;
  await ratchet.getActiveInterval('c0');
  assert.equal(harness.calls, before + 1, 'evicted entry must be refetched on next lookup');

  ratchet.invalidate('c1');
  assert.equal(ratchet._intervals.has('c1'), false, 'invalidate drops the mirror entry');
  ratchet.clearCachedIntervals();
  assert.equal(ratchet._intervals.size, 0, 'account-switch seam empties the mirror');
});
