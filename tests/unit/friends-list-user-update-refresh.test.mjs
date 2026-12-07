// Regression: a gateway USER_UPDATE renames a friend / swaps their avatar.
// live-update.js handleUserUpdate refreshes the cached relationship entry
// and calls renderFriendsList(), but the sidebar skipped the rebuild (and
// served the memoized model) because deriveFriendListFingerprint keyed only
// on entry identity -- an in-place username/avatar_url edit produced the
// same fingerprint, so the mounted row kept the stale name/avatar forever.
// Scalar checks only, against the pure derivation in friends/lists/derive.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  deriveFriendListFingerprint,
  getFriendListModel,
  invalidateFriendListModel,
} = await import('../../src/js/friends/lists/derive.js');

function roster() {
  return [
    { user_id: '1', status: 'friend', username: 'Alice', avatar_url: 'https://cdn/old.png', presence: { status: 'online' } },
    { user_id: '2', status: 'friend', username: 'Bob', presence: { status: 'offline' } },
  ];
}

test('in-place username/avatar refresh changes the fingerprint', () => {
  const relationships = roster();
  const before = deriveFriendListFingerprint(relationships, [], 'me');
  assert.equal(deriveFriendListFingerprint(relationships, [], 'me'), before, 'unchanged roster keeps one fingerprint');

  // Exactly what the pre-fix USER_UPDATE handler did: mutate the live entry.
  relationships[0].username = 'Alice Renamed';
  assert.notEqual(
    deriveFriendListFingerprint(relationships, [], 'me'), before,
    'renamed friend must not fingerprint as the stale row',
  );

  const renamed = deriveFriendListFingerprint(relationships, [], 'me');
  relationships[0].avatar_url = 'https://cdn/new.png';
  assert.notEqual(
    deriveFriendListFingerprint(relationships, [], 'me'), renamed,
    'avatar swap alone must also refresh the row',
  );
});

test('in-place presence edit keeps the fingerprint (presence patches in place)', () => {
  const relationships = roster();
  const before = deriveFriendListFingerprint(relationships, [], 'me');
  relationships[0].presence.status = 'dnd';
  relationships[0].presence = { status: 'idle', custom_status: 'brb' };
  assert.equal(
    deriveFriendListFingerprint(relationships, [], 'me'), before,
    'presence is updated on the mounted row directly; no rebuild needed',
  );
});

test('model is stale before the refresh key changes and fresh after', () => {
  invalidateFriendListModel();
  const relationships = roster();
  const stale = getFriendListModel(relationships, [], 'me');
  assert.equal(stale.friends[0].username, 'Alice');

  // USER_UPDATE: refreshed display fields on the cached entry.
  Object.assign(relationships[0], { username: 'Alice Renamed', avatar_url: 'https://cdn/new.png' });
  const fresh = getFriendListModel(relationships, [], 'me');

  assert.notEqual(fresh, stale, 'refreshed entry must not return the memoized stale model');
  assert.equal(fresh.friends[0].username, 'Alice Renamed');
  assert.equal(fresh.friends[0].avatar_url, 'https://cdn/new.png');
  assert.equal(fresh.friends[1].username, 'Bob', 'untouched rows are unchanged');
});

test('in-place status change also invalidates (grouping field)', () => {
  const relationships = roster();
  const before = deriveFriendListFingerprint(relationships, [], 'me');
  relationships[1].status = 'blocked';
  assert.notEqual(deriveFriendListFingerprint(relationships, [], 'me'), before);
});
