// Regressions for two state-layer weaknesses:
//  * the ratchet interval cache must not leak key material between accounts
//    that switch inside a single tab (reconcileUserScopedCache does not clear
//    this module);
//  * TTL eviction must not widen to every channel when a falsy-but-supplied
//    channel id reaches it (e.g. "" from String(undefined-ish server data)).
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import { ratchetIntervalCache } from '../../src/js/state/ratchet.js';
import { evictExpiredMessages } from '../../src/js/state/eviction.js';
import { MESSAGE_CACHE_TTL_MS } from '../../src/js/state-helpers.js';

function asUser(id) {
  globalThis.window = { AppState: { currentUser: id == null ? null : { id } } };
}

test('ratchet interval cache is isolated per signed-in user', () => {
  const originalWindow = globalThis.window;
  try {
    asUser('user-a');
    ratchetIntervalCache.clear();
    ratchetIntervalCache.set('channel-1', 'interval-for-a');

    // Switching accounts in the same tab must not expose the old account's
    // cached ratchet material under the same channel id.
    asUser('user-b');
    assert.equal(ratchetIntervalCache.get('channel-1'), null);
    ratchetIntervalCache.set('channel-1', 'interval-for-b');
    assert.equal(ratchetIntervalCache.get('channel-1'), 'interval-for-b');

    asUser('user-a');
    assert.equal(ratchetIntervalCache.get('channel-1'), 'interval-for-a');

    // Deletion and recency refresh are scoped too.
    asUser('user-b');
    ratchetIntervalCache.delete('channel-1');
    assert.equal(ratchetIntervalCache.get('channel-1'), null);
    asUser('user-a');
    assert.equal(ratchetIntervalCache.get('channel-1'), 'interval-for-a');
  } finally {
    ratchetIntervalCache.clear();
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('a crafted channel id cannot forge another user namespace', () => {
  const originalWindow = globalThis.window;
  try {
    asUser('victim');
    ratchetIntervalCache.clear();
    ratchetIntervalCache.set('secret', 'victim-secret');

    asUser('attacker');
    // Length-prefixed scope prevents '1:attacker:...' style collisions.
    ratchetIntervalCache.set('attacker:secret', 'nope');
    assert.equal(ratchetIntervalCache.get('secret'), null);
    assert.notEqual(ratchetIntervalCache.get('attacker:secret'), 'victim-secret');

    asUser('victim');
    assert.equal(ratchetIntervalCache.get('secret'), 'victim-secret');
  } finally {
    ratchetIntervalCache.clear();
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

async function makeState(records) {
  const dbName = `state-eviction-test-${Math.random().toString(36).slice(2)}`;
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

function old(channel, id) {
  return { id, channel_id: channel, created_at: Date.now() - MESSAGE_CACHE_TTL_MS - 5000 };
}

test('TTL eviction with a falsy supplied channel id stays scoped to that channel', async () => {
  const oldOther = old('channel-other', 'other-old');
  const { db, dbName } = await makeState([
    old('', 'empty-old'),
    old(0, 'zero-old'),
    oldOther,
    { id: 'fresh-other', channel_id: 'channel-other', created_at: Date.now() },
  ]);
  try {
    const appState = { db };
    await evictExpiredMessages(appState, '');
    let remaining = await idsIn(db);
    assert.ok(!remaining.includes('empty-old'), 'falsy channel old message evicted');
    assert.ok(remaining.includes('other-old'), 'other channel old message preserved');
    assert.ok(remaining.includes('zero-old'), 'numeric-zero channel old message preserved');

    await evictExpiredMessages(appState, 0);
    remaining = await idsIn(db);
    assert.ok(!remaining.includes('zero-old'), 'channel 0 old message evicted');
    assert.ok(remaining.includes('other-old'), 'other channel still preserved');

    // Omitting the id still means "every channel" — do not weaken that.
    await evictExpiredMessages(appState, undefined);
    remaining = await idsIn(db);
    assert.ok(!remaining.includes('other-old'), 'global TTL eviction still works');
    assert.ok(remaining.includes('fresh-other'), 'fresh message survives TTL eviction');
  } finally {
    db.close();
    indexedDB.deleteDatabase(dbName);
  }
});
