// Account switches that happen in the same browser (without an explicit
// logout/clearCache) must not hand the new account the previous account's
// browser-scoped caches. reconcileUserScopedCache is the single reconciliation
// point called from both the cached-user boot path and the getMe() path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { reconcileUserScopedCache } = await import(
  '../../src/js/app/lifecycle.js'
);

const CACHED_KEYS = [
  'plexichat-recent-dms',
  'plexichat-last-channel-id',
  'plexichat-last-dm',
  'plexichat-fixed-dm-id',
  'plexichat_api_cache',
  'plexichat_url_previews',
];
// Keys that are device/server preferences or auth state, not per-account
// caches. Clearing these on an account switch would be a regression.
const PRESERVED_KEYS = [
  'plexichat_server_url',
  'plexichat_server_address',
  'plexichat-theme',
  'plexichat_token',
];

function seed() {
  localStorage.clear();
  for (const key of CACHED_KEYS) localStorage.setItem(key, `old-account-${key}`);
  for (const key of PRESERVED_KEYS) localStorage.setItem(key, `keep-${key}`);
}

test('first boot records the active account without dropping caches', () => {
  seed();
  reconcileUserScopedCache('user-a');
  assert.equal(localStorage.getItem('plexichat-active-user-id'), 'user-a');
  for (const key of CACHED_KEYS) {
    assert.equal(localStorage.getItem(key), `old-account-${key}`, key);
  }
});

test('a repeated boot for the same account leaves caches untouched', () => {
  seed();
  reconcileUserScopedCache('user-a');
  reconcileUserScopedCache('user-a');
  for (const key of CACHED_KEYS) {
    assert.equal(localStorage.getItem(key), `old-account-${key}`, key);
  }
});

test('switching accounts clears every browser-scoped cache, keeping preferences', () => {
  seed();
  reconcileUserScopedCache('user-a');
  reconcileUserScopedCache('user-b');

  assert.equal(localStorage.getItem('plexichat-active-user-id'), 'user-b');
  for (const key of CACHED_KEYS) {
    assert.equal(
      localStorage.getItem(key),
      null,
      `${key} must not survive an account switch`,
    );
  }
  for (const key of PRESERVED_KEYS) {
    assert.equal(localStorage.getItem(key), `keep-${key}`, key);
  }
});

test('blocked storage does not throw and an absent user id is a no-op', () => {
  const original = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('SecurityError'); },
      removeItem() { throw new Error('SecurityError'); },
    };
    assert.doesNotThrow(() => reconcileUserScopedCache('user-a'));
    assert.doesNotThrow(() => reconcileUserScopedCache(null));
  } finally {
    globalThis.localStorage = original;
  }
});
