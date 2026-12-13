// Perf guard for the per-channel message-cache cap.
//
// enforceMessageCap() used to trim a channel by walking the GLOBAL created_at
// index from the oldest record and skipping every row that belonged to another
// channel. Evicting one message from a busy channel therefore stepped over the
// entire multi-channel cache. It now scans the channel's own rows through the
// channel_id index, so the work is bounded by that channel's (capped) bucket.
//
// The scalar here is the number of IDBCursor.continue() steps: with 3000 older
// rows in other channels, the global walk needs ~3001 steps while the scoped
// walk needs ~cap. No timing-based assertions.

import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import { enforceMessageCap } from '../../src/js/state/eviction.js';
import { MESSAGE_CACHE_CAP_PER_CHANNEL } from '../../src/js/state-helpers.js';

async function makeState(records) {
  const dbName = `message-cap-scope-test-${Math.random().toString(36).slice(2)}`;
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('messages', { keyPath: 'id' });
      store.createIndex('channel_id', 'channel_id');
      store.createIndex('created_at', 'created_at');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction('messages', 'readwrite');
    const store = tx.objectStore('messages');
    records.forEach((r) => store.put(r));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return { db, dbName };
}

async function idsIn(db) {
  return new Promise((resolve, reject) => {
    const req = db.transaction('messages', 'readonly').objectStore('messages').getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Count real cursor advances for the duration of `fn`, then restore the
// prototype even when the call throws.
async function countCursorSteps(fn) {
  const proto = globalThis.IDBCursor.prototype;
  const original = proto.continue;
  let steps = 0;
  proto.continue = function (...args) {
    steps += 1;
    return original.apply(this, args);
  };
  try {
    await fn();
  } finally {
    proto.continue = original;
  }
  return steps;
}

test('cap eviction scans only the target channel, not the whole message store', async () => {
  const cap = MESSAGE_CACHE_CAP_PER_CHANNEL;
  const channel = 'target-channel';
  const records = [];
  // 3000 older rows in other channels: a global created_at walk must cross
  // every one of them before it reaches the target channel.
  for (let i = 0; i < 3000; i += 1) {
    records.push({ id: `other-${i}`, channel_id: `other-${i % 5}`, created_at: i });
  }
  // cap + 1 rows in the target channel, all newer than the other channels'.
  for (let i = 0; i <= cap; i += 1) {
    records.push({ id: `target-${i}`, channel_id: channel, created_at: 10000 + i });
  }
  const { db, dbName } = await makeState(records);
  try {
    const steps = await countCursorSteps(() => enforceMessageCap({ db }, channel));
    assert.ok(steps <= cap + 2,
      `expected at most ${cap + 2} cursor steps (channel-scoped), saw ${steps}`);

    const remaining = new Set(await idsIn(db));
    assert.ok(!remaining.has('target-0'), 'oldest target message evicted');
    for (let i = 1; i <= cap; i += 1) {
      assert.ok(remaining.has(`target-${i}`), `target-${i} kept`);
    }
    assert.equal(remaining.size, 3000 + cap, 'other channels untouched, one row trimmed');

    // A channel already at the cap short-circuits on the count, before a
    // cursor is ever opened.
    const again = await countCursorSteps(() => enforceMessageCap({ db }, channel));
    assert.equal(again, 0, 'no cursor work when the channel is at the cap');
  } finally {
    db.close();
    indexedDB.deleteDatabase(dbName);
  }
});

test('cap eviction orders by normalized timestamp, not IndexedDB type order', async () => {
  const cap = MESSAGE_CACHE_CAP_PER_CHANNEL;
  const channel = 'mixed-timestamps';
  const records = [];
  // Numeric timestamps sort before strings in IndexedDB key order, even though
  // the ISO row below is older in real time.
  for (let i = 0; i < cap; i += 1) {
    records.push({ id: `num-${i}`, channel_id: channel, created_at: 1e12 + i });
  }
  records.push({ id: 'iso-oldest', channel_id: channel, created_at: '2000-01-01T00:00:00Z' });
  const { db, dbName } = await makeState(records);
  try {
    await enforceMessageCap({ db }, channel);
    const remaining = new Set(await idsIn(db));
    assert.ok(!remaining.has('iso-oldest'), 'the actually oldest row is evicted');
    assert.equal(remaining.size, cap, 'exactly one row trimmed');
  } finally {
    db.close();
    indexedDB.deleteDatabase(dbName);
  }
});
