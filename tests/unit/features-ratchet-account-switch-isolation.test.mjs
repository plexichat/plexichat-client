// An in-tab account switch keeps this tab's modules loaded. PlexiRatchet's
// singleton keeps a module-level, channel-id-keyed in-memory map of ratchet
// intervals (`_intervals` in channel-ratchet.js). Those intervals hold per-user
// key material (start_key): state/ratchet.js scopes its own copy by the signed
// in identity, but the singleton's mirror is keyed ONLY by channel id and is
// consulted FIRST in getActiveInterval(), before the scoped cache or any
// network refresh. Without an owner seam a second account that cannot refresh
// (403) is decrypted with — and therefore served — the previous account's
// private key material straight from memory.
//
// Minimal browser stubs only. No happy-dom DOM deep-diff assertions (they OOM).
import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
  getItem(k) { return storage.has(k) ? storage.get(k) : null; },
  setItem(k, v) { storage.set(k, String(v)); },
  removeItem(k) { storage.delete(k); },
  clear() { storage.clear(); },
};
const AppState = {
  currentUser: null,
  channels: {}, members: {}, messages: {}, relationships: [],
  roles: {}, permissions: {}, lastRead: {}, unreadCounts: {},
};
globalThis.window = {
  AppState,
  addEventListener() {},
  location: { pathname: '/app', search: '' },
  history: { replaceState() {} },
};
globalThis.AppState = AppState;
globalThis.document = { addEventListener() {}, hidden: false, getElementById() { return null; } };

// Backing cache used by the singleton's `cache` adapter. Mirrors the wiring in
// state.js -> state/ratchet.js, which is scoped by currentUser.id.
const ratchetModule = await import('../../src/js/state/ratchet.js');
const ratchetIntervalCache = ratchetModule.ratchetIntervalCache;
globalThis.window.getCachedChannelRatchetInterval = (channelId) => ratchetIntervalCache.get(channelId);
globalThis.window.cacheChannelRatchetInterval = (channelId, interval) => ratchetIntervalCache.set(channelId, interval);
globalThis.window.invalidateChannelRatchetInterval = (channelId) => ratchetIntervalCache.delete(channelId);

// A channel the two accounts both have a row for, so a stale interval keyed by
// that resource id would otherwise be reused for both.
const SHARED_CHANNEL = 'channel-shared';

// API control. A successful first load seeds A's private interval; after the
// switch every refresh is denied, so only a stale in-memory copy could surface.
const api = {
  async getMyFeatures() { return { features: ['channel_ratchet_encryption'] }; },
  async getChannelRatchet() {
    return { interval: { interval_id: 1, start_key: 'A-PRIVATE-START-KEY' } };
  },
  async getChannelIntervals() { return []; },
};
function denyRefresh() {
  api.getChannelRatchet = async () => ({ error: { code: 403, message: 'denied' } });
}
function allowRefresh() {
  api.getChannelRatchet = async () => ({ interval: { interval_id: 2, start_key: 'B-PRIVATE-START-KEY' } });
}
globalThis.PlexiAPI = api;

await import('../../src/js/channel-ratchet.js');
const ratchetFeatures = await import('../../src/js/features/ratchet.js');
const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');
assert.equal(typeof globalThis.PlexiRatchet, 'function', 'PlexiRatchet must load');

// Force singleton creation, then return it for direct interval inspection.
async function singleton() {
  await ratchetFeatures.decryptMessageForRender(SHARED_CHANNEL, { id: 'm0', content: 'plain' });
  const inst = globalThis.window.__plexiRatchetInstance;
  assert.ok(inst, 'ratchet singleton must be installed');
  return inst;
}

function startKeys(inst) {
  return [...inst._intervals.values()].map(v => v.start_key);
}

test('an account switch drops the previous account cached ratchet interval (denied refresh cannot resurrect it)', async () => {
  storage.clear();
  ratchetIntervalCache.clear();
  AppState.currentUser = { id: 'user-A' };
  reconcileUserScopedCache('user-A');

  const inst = await singleton();
  // User A loads the shared channel; its private interval is cached in memory
  // by the singleton, keyed only by the channel id.
  const aInterval = await inst.getActiveInterval(SHARED_CHANNEL);
  assert.equal(aInterval.start_key, 'A-PRIVATE-START-KEY', 'baseline: A private interval cached');

  // Identity changes but the tab's modules (and the singleton) stay loaded.
  AppState.currentUser = { id: 'user-B' };
  reconcileUserScopedCache('user-B');
  denyRefresh();

  // The scoped backing cache misses for B, and the network refresh is denied,
  // so the ONLY way an interval can be returned is A's stale in-memory copy.
  const leaked = await inst.getActiveInterval(SHARED_CHANNEL);
  assert.equal(
    leaked, null,
    `user B must not be served user A cached ratchet key material; got ${leaked && leaked.start_key}`,
  );
});

test('reconciling the same account again preserves its live cached interval', async () => {
  storage.clear();
  ratchetIntervalCache.clear();
  // Current identity is user-B from the switch test.
  assert.equal(AppState.currentUser.id, 'user-B');
  allowRefresh();
  reconcileUserScopedCache('user-B'); // baseline identity for this test

  const inst = await singleton();
  inst._intervals.clear(); // ensure a clean per-test baseline on the singleton
  const bInterval = await inst.getActiveInterval(SHARED_CHANNEL);
  assert.equal(bInterval.start_key, 'B-PRIVATE-START-KEY');

  reconcileUserScopedCache('user-B'); // same identity: no owner change
  const after = await inst.getActiveInterval(SHARED_CHANNEL);
  assert.deepEqual(startKeys(inst), ['B-PRIVATE-START-KEY'], 'same-account reconcile must keep the live interval');
  assert.equal(after.start_key, 'B-PRIVATE-START-KEY');
});

test('a second switch clears the second account cached interval as well', async () => {
  storage.clear();
  ratchetIntervalCache.clear();
  AppState.currentUser = { id: 'user-C' };
  reconcileUserScopedCache('user-C');
  denyRefresh();

  const inst = await singleton();
  const leaked = await inst.getActiveInterval(SHARED_CHANNEL);
  assert.equal(
    leaked, null,
    `user C must not inherit user B cached interval; got ${leaked && leaked.start_key}`,
  );
  assert.deepEqual(startKeys(inst), [], 'singleton in-memory interval map must be empty after the switch');
});
