// Perf + correctness regression for deriveFriendListModel().
//
// Before: a self-filter pass and a dedupe pass, then FOUR independent status
// filters (pending incoming / pending outgoing / friends / blocked) and a
// separate blocked scan. That is five full walks of the roster and five
// `status` reads per entry for one grouping, on every derivation-cache miss
// (first render after load, every structural roster change).
// After: one pass drops self, dedupes by user id and fills all four buckets
// (plus the friend/hidden id sets) at once; only the blocked-scan pass remains.
// `status` reads are counted through a getter, so before/after is a
// deterministic number, not a timing flake.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  deriveFriendListModel,
  getBlockedUserIds,
} = await import('../../src/js/friends/lists/derive.js');

// The exact pre-change algorithm, inlined only to establish the "before"
// number on the very same counting objects.
function oldDerive(rels, currentUserId) {
  const selfId = String(currentUserId ?? '');
  const otherRelationships = rels.filter(r => String(r.user_id) !== selfId);
  const seenUserIds = new Set();
  const uniqueRelationships = otherRelationships.filter(r => {
    const uid = String(r.user_id);
    if (seenUserIds.has(uid)) return false;
    seenUserIds.add(uid);
    return true;
  });
  const pendingIncoming = uniqueRelationships.filter(r => r.status === 'pending_incoming');
  const pendingOutgoing = uniqueRelationships.filter(r => r.status === 'pending_outgoing');
  const friends = uniqueRelationships.filter(r => r.status === 'friend');
  const blocked = uniqueRelationships.filter(r => r.status === 'blocked');
  const blockedIds = getBlockedUserIds(rels);
  const friendUserIds = new Set(friends.map(f => String(f.user_id)));
  const hiddenUserIds = new Set(
    [...pendingIncoming, ...pendingOutgoing].map(r => String(r.user_id)),
  );
  for (const id of blockedIds) hiddenUserIds.add(id);
  const visibleFriends = friends.filter(f => !blockedIds.has(String(f.user_id)));
  return {
    pendingIncoming, pendingOutgoing, friends, blocked, uniqueRelationships,
    blockedIds, friendUserIds, hiddenUserIds, visibleFriends,
  };
}

function countingRoster(count, readCounter) {
  const statuses = ['friend', 'pending_incoming', 'pending_outgoing', 'blocked'];
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const row = { user_id: `u-${i}`, username: `User ${i}` };
    Object.defineProperty(row, 'status', {
      enumerable: true,
      get() {
        readCounter.reads += 1;
        return statuses[i % statuses.length];
      },
    });
    rows.push(row);
  }
  return rows;
}

const ids = (rows) => rows.map(r => String(r.user_id));

test('one bucketing pass replaces four status filters plus the blocked scan', () => {
  const N = 1000;
  const counter = { reads: 0 };
  const rels = countingRoster(N, counter);

  counter.reads = 0;
  const oldModel = oldDerive(rels, 'me');
  const oldReads = counter.reads;

  counter.reads = 0;
  const newModel = deriveFriendListModel(rels, [], 'me');
  const newReads = counter.reads;

  // 4 bucket filters + getBlockedUserIds over the full roster.
  assert.equal(oldReads, N * 5, `old code read status five times per entry (got ${oldReads})`);
  // 1 switch over the roster + getBlockedUserIds.
  assert.equal(newReads, N * 2, `new code reads status twice per entry (got ${newReads})`);
  assert.ok(oldReads / Math.max(1, newReads) >= 2,
    `at least halved the roster walks: ${oldReads} -> ${newReads}`);

  // Same grouping, same order, same id sets.
  assert.deepEqual(ids(newModel.pendingIncoming), ids(oldModel.pendingIncoming));
  assert.deepEqual(ids(newModel.pendingOutgoing), ids(oldModel.pendingOutgoing));
  assert.deepEqual(ids(newModel.friends), ids(oldModel.friends));
  assert.deepEqual(ids(newModel.blocked), ids(oldModel.blocked));
  assert.deepEqual(ids(newModel.uniqueRelationships), ids(oldModel.uniqueRelationships));
  assert.deepEqual([...newModel.blockedIds], [...oldModel.blockedIds]);
  assert.deepEqual([...newModel.friendUserIds], [...oldModel.friendUserIds]);
  // Set membership, not insertion order: the single pass meets pending ids in
  // roster order, the old code appended incoming, outgoing, then blocked.
  assert.deepEqual(
    [...newModel.hiddenUserIds].sort(),
    [...oldModel.hiddenUserIds].sort(),
  );
  assert.deepEqual(ids(newModel.visibleFriends), ids(oldModel.visibleFriends));
});

test('dedupe still keeps the first occurrence in its own bucket', () => {
  const rels = [
    { user_id: 'me', status: 'friend' },
    { user_id: '1', status: 'pending_incoming' },
    { user_id: '1', status: 'blocked' },
    { user_id: '2', status: 'friend' },
    { user_id: '2', status: 'pending_outgoing' },
    { user_id: '3', status: 'blocked' },
  ];
  const model = deriveFriendListModel(rels, [], 'me');
  assert.deepEqual(ids(model.uniqueRelationships), ['1', '2', '3']);
  assert.deepEqual(ids(model.pendingIncoming), ['1']);
  assert.deepEqual(ids(model.friends), ['2']);
  assert.deepEqual(ids(model.blocked), ['3']);
  // The stale duplicate '1' is blocked in the raw roster, so the DM section
  // still hides it even though its first occurrence was a request.
  assert.deepEqual([...model.blockedIds], ['1', '3']);
  assert.ok(model.hiddenUserIds.has('1'));
});
