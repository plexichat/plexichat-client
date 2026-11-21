// An in-tab account switch keeps this tab's modules loaded. The threads pane
// keeps a module-level, channel-id-keyed cache of thread names / ids / states /
// message counts (`_threadsCache` in features/thread.js) plus a mirror in
// AppState.threads. Both survive a switch to a second account because
// reconcileUserScopedCache() never touched them. A second account that opens a
// shared channel (or whose refresh is denied) was served the first account's
// private thread list straight from memory. Regression test for that leak.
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
const AppState = { currentUser: null, threads: undefined };
globalThis.window = {
  AppState,
  addEventListener() {},
  location: { pathname: '/app', search: '' },
  history: { replaceState() {} },
};
globalThis.AppState = AppState;
globalThis.document = {
  addEventListener() {},
  hidden: false,
  getElementById() { return null; },
  querySelector() { return null; },
};
// A denied refresh: if the stale cache is not dropped on switch, the previous
// account's rows remain the only thing getCachedThreads() can return.
globalThis.PlexiAPI = {
  async listChannelThreads() { return { error: { code: 403, message: 'denied' } }; },
};

const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');
const thread = await import('../../src/js/features/thread.js');
const { getCachedThreads, fetchThreadsForChannel, getThreadCacheStats } = thread;
assert.ok(typeof getCachedThreads === 'function', 'thread accessors must load');

// Seed a private-looking thread list under the current identity by faking a
// successful first load, then restoring the denying API for the leak window.
async function seedThreadsFor(channelId, marker) {
  const real = globalThis.PlexiAPI.listChannelThreads;
  globalThis.PlexiAPI.listChannelThreads = async () => ([{
    id: `thread-${marker}`,
    name: `PRIVATE-${marker}-THREAD`,
    state: 'active',
    message_count: 3,
  }]);
  try {
    await fetchThreadsForChannel(channelId);
  } finally {
    globalThis.PlexiAPI.listChannelThreads = real;
  }
}

test('a same-tab account switch drops the previous account cached threads', async () => {
  storage.clear();
  AppState.threads = undefined;
  AppState.currentUser = { id: 'user-A' };
  reconcileUserScopedCache('user-A'); // establish the baseline identity
  await seedThreadsFor('channel-A-secret', 'A');

  assert.deepEqual(
    getCachedThreads('channel-A-secret').map(t => t.name),
    ['PRIVATE-A-THREAD'],
    'baseline: user A must have its own thread list cached',
  );

  // Identity changes but the tab's modules (and the thread cache) stay loaded.
  AppState.currentUser = { id: 'user-B' };
  reconcileUserScopedCache('user-B');

  assert.equal(
    getCachedThreads('channel-A-secret').some(t => t.name === 'PRIVATE-A-THREAD'),
    false,
    'user B must not be served user A cached private thread name',
  );
});

test('reconciling the same account again does not discard its live thread cache', async () => {
  storage.clear();
  assert.equal(AppState.currentUser.id, 'user-B'); // carried over from the switch test
  await seedThreadsFor('channel-B-secret', 'B');

  reconcileUserScopedCache('user-B'); // same identity: no owner change

  assert.deepEqual(
    getCachedThreads('channel-B-secret').map(t => t.name),
    ['PRIVATE-B-THREAD'],
    'a same-account reconcile must preserve the live cache',
  );
});

test('a second switch clears the second account cached threads as well', async () => {
  storage.clear();
  AppState.currentUser = { id: 'user-C' };
  reconcileUserScopedCache('user-C');

  assert.equal(
    getCachedThreads('channel-B-secret').some(t => t.name === 'PRIVATE-B-THREAD'),
    false,
    'user C must not inherit user B cached thread data',
  );
  const stats = getThreadCacheStats();
  assert.equal(stats.owner, 'user-C');
  assert.equal(stats.channels, 0);
});
