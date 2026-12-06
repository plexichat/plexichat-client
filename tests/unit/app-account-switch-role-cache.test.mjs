// A same-tab account switch (or a logout that wipes the localStorage marker)
// must not leave the previous account's server-keyed role/permission/member
// cache in memory. loadRolesForMembers() short-circuits on a cached
// AppState.roles[serverId], so a stale entry would make user B render user A's
// role names/colours/hoist flags for every shared server, and hasPermission()
// could read a stale grant. reconcileUserScopedCache() is the single
// reconciliation point and must drop all three maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const AppState = {
  roles: {},
  permissions: {},
  members: {},
};
globalThis.AppState = AppState;
window.AppState = AppState;

const { reconcileUserScopedCache } = await import(
  '../../src/js/app/lifecycle.js'
);

function seedPreviousAccountData() {
  AppState.roles = {
    'server-1': [{ id: 'admin', name: 'SecretAdminRole', color: '#ff0000' }],
  };
  AppState.permissions = {
    'server-1': { administrator: true, 'server.manage': true },
  };
  AppState.members = {
    'server-1': [{ user_id: 'old-user', username: 'old' }],
  };
}

function cachesAreEmpty() {
  return (
    Object.keys(AppState.roles).length === 0 &&
    Object.keys(AppState.permissions).length === 0 &&
    Object.keys(AppState.members).length === 0
  );
}

function cachesAreSeeded() {
  return (
    'server-1' in AppState.roles &&
    'server-1' in AppState.permissions &&
    'server-1' in AppState.members
  );
}

test('a direct account switch clears the previous account role/permission/member caches', () => {
  localStorage.clear();
  // Establish a baseline identity (this may reset state left by another test).
  reconcileUserScopedCache('baseline');
  localStorage.setItem('plexichat-active-user-id', 'user-a');
  seedPreviousAccountData();
  assert.equal(cachesAreSeeded(), true);

  reconcileUserScopedCache('user-b');

  assert.equal(cachesAreEmpty(), true);
});

test('a repeated boot for the same account keeps role caches intact', () => {
  localStorage.clear();
  reconcileUserScopedCache('same-user');
  seedPreviousAccountData();
  assert.equal(cachesAreSeeded(), true);

  reconcileUserScopedCache('same-user');

  assert.equal(cachesAreSeeded(), true);
});

test('logout wipes the marker but not memory; next login still clears role caches', () => {
  localStorage.clear();
  reconcileUserScopedCache('user-c');
  seedPreviousAccountData();
  assert.equal(cachesAreSeeded(), true);

  // clearCache()/logout removes every plexichat* key but leaves in-memory maps.
  localStorage.removeItem('plexichat-active-user-id');
  assert.equal(cachesAreSeeded(), true);

  reconcileUserScopedCache('user-d');

  assert.equal(cachesAreEmpty(), true);
  assert.equal(localStorage.getItem('plexichat-active-user-id') === 'user-d', true);
});

test('role caches are reconciled even when localStorage throws', () => {
  const original = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('SecurityError'); },
      removeItem() { throw new Error('SecurityError'); },
    };
    seedPreviousAccountData();
    // Different identity from the previous test's last reconciled user ('user-d').
    reconcileUserScopedCache('user-e');

    assert.equal(cachesAreEmpty(), true);
  } finally {
    globalThis.localStorage = original;
  }
});

test('an absent user id is a no-op for the role cache', () => {
  seedPreviousAccountData();
  reconcileUserScopedCache(null);
  assert.equal(cachesAreSeeded(), true);
});
