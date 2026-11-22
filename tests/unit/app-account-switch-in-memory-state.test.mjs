// Account switches (and logout followed by a fresh login in the same tab)
// must not leave the previous account's in-memory, channel-keyed state behind.
// reconcileUserScopedCache is the single reconciliation point; it now tracks
// the identity in memory as well as through the localStorage marker, because
// clearCache()/logout deletes that marker without resetting these maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const AppState = {
  lastRead: {},
  unreadCounts: {},
};
globalThis.AppState = AppState;
window.AppState = AppState;

const { reconcileUserScopedCache } = await import(
  '../../src/js/app/lifecycle.js'
);

function seedOldUser() {
  AppState.lastRead = { 'channel-old': { messageId: 'm-old', timestamp: 't' } };
  AppState.unreadCounts = { 'channel-old': 7 };
}

test('first boot records the account without clearing in-memory state', () => {
  localStorage.clear();
  seedOldUser();
  reconcileUserScopedCache('user-a');
  assert.equal(localStorage.getItem('plexichat-active-user-id'), 'user-a');
  assert.deepEqual(AppState.lastRead, { 'channel-old': { messageId: 'm-old', timestamp: 't' } });
  assert.deepEqual(AppState.unreadCounts, { 'channel-old': 7 });
});

test('a repeated boot for the same account keeps read state intact', () => {
  localStorage.clear();
  seedOldUser();
  reconcileUserScopedCache('user-a');
  reconcileUserScopedCache('user-a');
  assert.equal('channel-old' in AppState.lastRead, true);
  assert.equal('channel-old' in AppState.unreadCounts, true);
});

test('a direct account switch clears the previous account channel-keyed state', () => {
  localStorage.clear();
  seedOldUser();
  localStorage.setItem('plexichat-active-user-id', 'user-a');
  reconcileUserScopedCache('user-b');
  assert.deepEqual(AppState.lastRead, {});
  assert.deepEqual(AppState.unreadCounts, {});
});

test('logout wipes the marker but not memory; the next login still reconciles', () => {
  localStorage.clear();
  // Establish user A as the current identity first (this may reset state left
  // by the previous test), then populate this account's in-memory maps.
  reconcileUserScopedCache('user-a');
  seedOldUser();
  // clearCache() removes every plexichat* localStorage key, including the
  // active-user marker, while this tab's in-memory maps are untouched.
  localStorage.removeItem('plexichat-active-user-id');
  assert.equal('channel-old' in AppState.lastRead, true);

  reconcileUserScopedCache('user-b');
  assert.deepEqual(AppState.lastRead, {});
  assert.deepEqual(AppState.unreadCounts, {});
  assert.equal(localStorage.getItem('plexichat-active-user-id'), 'user-b');
});

test('in-memory state is reconciled even when localStorage throws', () => {
  const original = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('SecurityError'); },
      removeItem() { throw new Error('SecurityError'); },
    };
    seedOldUser();
    // Different identity from the previous test's last reconciled user ('user-b').
    reconcileUserScopedCache('user-c');
    assert.deepEqual(AppState.lastRead, {});
    assert.deepEqual(AppState.unreadCounts, {});
  } finally {
    globalThis.localStorage = original;
  }
});

test('an absent user id is a no-op', () => {
  seedOldUser();
  reconcileUserScopedCache(null);
  assert.equal('channel-old' in AppState.lastRead, true);
});
