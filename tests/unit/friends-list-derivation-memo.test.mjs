// The sidebar used to re-derive its whole structural model (self-filter,
// dedupe, status buckets, blocked-DM filtering and DM-only merge) inline on
// every rebuild. These tests pin the bounded memo added in friends/lists/derive:
// a cache hit returns the same model, replaced roster entries / ids invalidate
// (in-place presence edits stay correct through shared references), the cache
// is entry-capped / LRU, and explicit invalidation works.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  FRIEND_LIST_MODEL_CACHE_CAP,
  friendListModelCache,
  deriveFriendListFingerprint,
  getBlockedUserIds,
  deriveFriendListModel,
  getFriendListModel,
  invalidateFriendListModel,
} = await import('../../src/js/friends/lists/derive.js');

function seed() {
  return {
    relationships: [
      { user_id: 'me', status: 'friend', username: 'Me' },
      { user_id: '1', status: 'friend', username: 'Alice', presence: { status: 'online' } },
      { user_id: '2', status: 'friend', username: 'Bob' },
      { user_id: '3', status: 'pending_incoming', username: 'Cara', message: 'hi' },
      { user_id: '4', status: 'pending_outgoing', username: 'Dan' },
      { user_id: '5', status: 'blocked', username: 'Eve', avatar_url: 'https://cdn/e.png' },
      // duplicate of Alice - first occurrence wins
      { user_id: '1', status: 'blocked', username: 'Alice (stale)' },
    ],
    dmChannels: [
      { id: 'c1', recipient: { id: '1', username: 'Alice' } },
      { id: 'c2', recipient: { id: '6', username: 'Frank' } },
      { id: 'c3', recipient_id: '6' }, // duplicate of c2 by user id
      { id: 'c4', recipient: { id: '5', username: 'Eve' } }, // blocked -> hidden
      { id: 'c5', recipient: { id: '3', username: 'Cara' } }, // pending -> hidden
      { id: 'c6', recipient: { id: 'me', username: 'Me' } }, // self -> hidden
      { id: 'c7' }, // no recipient -> skipped
    ],
    currentUserId: 'me',
  };
}

test('deriveFriendListModel keeps the exact inline-derivation semantics', () => {
  const { relationships, dmChannels, currentUserId } = seed();
  const m = deriveFriendListModel(relationships, dmChannels, currentUserId);

  assert.deepEqual(m.uniqueRelationships.map(r => r.user_id), ['1', '2', '3', '4', '5']);
  assert.deepEqual(m.pendingIncoming.map(r => r.user_id), ['3']);
  assert.deepEqual(m.pendingOutgoing.map(r => r.user_id), ['4']);
  assert.deepEqual(m.friends.map(r => r.user_id), ['1', '2']);
  assert.deepEqual(m.blocked.map(r => r.user_id), ['5']);
  // A stale duplicate 'blocked' row still contributes its id to blockedIds,
  // exactly as the inline code did (defense in depth for the DM section).
  assert.deepEqual([...m.blockedIds], ['5', '1']);
  assert.deepEqual(m.visibleFriends.map(r => r.user_id), ['2']);
  assert.deepEqual(m.dmOnly.map(d => d.user_id), ['6']);
  assert.deepEqual(m.dmOnly[0], {
    user_id: '6', username: 'Frank', status: 'dm', channel_id: 'c2',
  });
  assert.deepEqual(m.directMessages.map(r => r.user_id), ['2', '6']);
});

test('getBlockedUserIds is unchanged by the extraction', () => {
  const { relationships } = seed();
  assert.deepEqual([...getBlockedUserIds(relationships)], ['5', '1']);
  assert.deepEqual([...getBlockedUserIds([])], []);
  assert.deepEqual([...getBlockedUserIds(undefined)], []);
  assert.deepEqual([...getBlockedUserIds(null)], []);
});

test('repeated renders over unchanged inputs reuse one cached model', () => {
  invalidateFriendListModel();
  const { relationships, dmChannels, currentUserId } = seed();
  const first = getFriendListModel(relationships, dmChannels, currentUserId);
  for (let i = 0; i < 10; i += 1) {
    assert.equal(
      getFriendListModel(relationships, dmChannels, currentUserId),
      first,
      'memo hit returns the identical model object (no re-derivation)',
    );
  }
  assert.equal(friendListModelCache.size, 1);
});

test('replaced roster entries / ids invalidate; in-place edits stay live', () => {
  invalidateFriendListModel();
  const { relationships, dmChannels, currentUserId } = seed();
  const first = getFriendListModel(relationships, dmChannels, currentUserId);
  const key = deriveFriendListFingerprint(relationships, dmChannels, currentUserId);

  // The app replaces relationship/channel objects whenever membership,
  // status or any rendered field changes, and replaces currentUser on login.
  // A new object (or a different id) changes the identity-based key, so none
  // of these may return the previously cached model.
  const changed = [
    [relationships.map(r => ({ ...r })).filter(r => r.user_id !== '2'), dmChannels, currentUserId],
    [relationships.map(r => r.user_id === '1' ? { ...r, status: 'blocked' } : { ...r }), dmChannels, currentUserId],
    [relationships.map(r => r.user_id === '1' ? { ...r, username: 'Mallory' } : { ...r }), dmChannels, currentUserId],
    [relationships.map(r => r.user_id === '3' ? { ...r, message: 'changed' } : { ...r }), dmChannels, currentUserId],
    [relationships.map(r => r.user_id === '5' ? { ...r, avatar_url: 'https://cdn/new.png' } : { ...r }), dmChannels, currentUserId],
    [relationships.map(r => r.user_id === '1' ? { ...r, presence: { status: 'offline', custom_status: 'brb' } } : { ...r }), dmChannels, currentUserId],
    [relationships, dmChannels.map(ch => ({ ...ch, recipient: ch.recipient ? { ...ch.recipient, username: ' Renamed' } : undefined })), currentUserId],
    [relationships, dmChannels, 'someone-else'],
  ];
  for (const inputs of changed) {
    const model = getFriendListModel(...inputs);
    assert.notEqual(model, first, 'changed input produced a fresh model');
    assert.notEqual(
      deriveFriendListFingerprint(...inputs),
      key,
      'changed input produced a different key',
    );
  }

  // The only in-place mutation the app performs on a relationship is its
  // presence. The model stores the live object reference, so reusing the
  // cached model on a hit still renders the *current* presence -- no stale
  // data, without paying for a full re-derivation.
  invalidateFriendListModel();
  const { relationships: live, dmChannels: dms } = seed();
  const before = getFriendListModel(live, dms, 'me');
  live.find(r => r.user_id === '1').presence.status = 'dnd';
  const after = getFriendListModel(live, dms, 'me');
  assert.equal(after, before, 'same objects -> memo hit');
  assert.equal(
    after.friends.find(r => r.user_id === '1').presence.status,
    'dnd',
    'in-place presence edit is visible through the cached model',
  );
});

test('memo is bounded and evicts least-recently-used entries', () => {
  invalidateFriendListModel();
  assert.ok(FRIEND_LIST_MODEL_CACHE_CAP > 0);
  // Stable rosters so each key is stable when the same inputs are replayed.
  const rosters = [];
  for (let i = 0; i < FRIEND_LIST_MODEL_CACHE_CAP + 5; i += 1) {
    rosters.push([{ user_id: String(i), status: 'friend' }]);
  }
  for (const roster of rosters) getFriendListModel(roster, [], 'me');
  assert.equal(friendListModelCache.size, FRIEND_LIST_MODEL_CACHE_CAP);

  // The oldest (evicted) key is recomputed; the newest is still a hit.
  const oldest = deriveFriendListFingerprint(rosters[0], [], 'me');
  const newest = deriveFriendListFingerprint(rosters[rosters.length - 1], [], 'me');
  const newestModel = friendListModelCache.get(newest);
  assert.equal(friendListModelCache.has(oldest), false, 'oldest entry evicted');
  getFriendListModel(rosters[0], [], 'me');
  assert.equal(friendListModelCache.has(oldest), true, 'evicted key recomputed');
  assert.equal(friendListModelCache.get(newest), newestModel, 'newest entry retained');
});

test('invalidateFriendListModel drops every cached model', () => {
  const { relationships, dmChannels, currentUserId } = seed();
  const before = getFriendListModel(relationships, dmChannels, currentUserId);
  assert.ok(friendListModelCache.size > 0);
  invalidateFriendListModel();
  assert.equal(friendListModelCache.size, 0);
  assert.notEqual(getFriendListModel(relationships, dmChannels, currentUserId), before);
});
