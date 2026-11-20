// The channel list used to re-run three (and, with categories, many) .filter()
// passes over AppState.channels[serverId] on every renderChannelList() call —
// cached load, fresh load, gateway create/update/delete, server re-selection,
// unread refresh. These tests pin the bounded, version-keyed memo: identical
// output with fewer derivations, every relevant input in the key (no stale
// data after a version bump or a server switch), and a hard entry cap.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  CHANNEL_LIST_MEMO_CAP,
  bumpChannelStateVersion,
  channelListMemoSize,
  clearChannelListMemo,
  deriveChannelGroups,
  emptyChannelBucket,
  getCachedChannelGroups,
  getChannelStateVersion,
} = await import('../../src/js/modules/servers/channels-list-memo.js');

function makeChannels(categories = 2, perCategory = 4, uncategorized = 3) {
  const channels = [];
  for (let i = 0; i < categories; i += 1) {
    channels.push({ id: `cat-${i}`, channel_type: 'category', name: `Category ${i}` });
    for (let j = 0; j < perCategory; j += 1) {
      channels.push({
        id: `ch-${i}-${j}`,
        channel_type: j % 2 ? 'voice' : 'text',
        category_id: `cat-${i}`,
        name: `Channel ${i}-${j}`,
      });
    }
  }
  for (let k = 0; k < uncategorized; k += 1) {
    channels.push({ id: `loose-${k}`, channel_type: 'text', name: `Loose ${k}` });
  }
  return channels;
}

/** The old inline grouping, verbatim, with a visit counter for measurement. */
function legacyGrouping(channels, stats) {
  for (const channel of channels) {
    stats.visits += 1;
  }
  const categories = channels.filter((c) => {
    stats.visits += 1;
    return c.channel_type === 'category';
  });
  const uncategorized = channels.filter((c) => {
    stats.visits += 1;
    return !c.category_id && c.channel_type !== 'category';
  });
  const byCategory = new Map();
  for (const category of categories) {
    byCategory.set(category.id, channels.filter((c) => {
      stats.visits += 1;
      return c.category_id === category.id;
    }));
  }
  return { categories, uncategorized, byCategory };
}

function ids(channels) {
  return channels.map((c) => c.id);
}

test('derived grouping matches the old inline filter passes exactly', () => {
  const channels = makeChannels();
  const legacy = legacyGrouping(channels, { visits: 0 });
  const derived = deriveChannelGroups(channels);
  assert.deepEqual(ids(derived.categories), ids(legacy.categories));
  assert.deepEqual(ids(derived.uncategorized), ids(legacy.uncategorized));
  assert.deepEqual(derived.categories.length + derived.uncategorized.length
    + [...derived.byCategory.values()].reduce((n, b) => n + b.length, 0), channels.length);
  for (const [id, bucket] of legacy.byCategory) {
    assert.deepEqual(ids(derived.byCategory.get(id)), ids(bucket));
  }
});

test('memo returns the identical grouping on a hit and recomputes after a version bump', () => {
  clearChannelListMemo();
  const channels = makeChannels();
  const before = getChannelStateVersion();

  const first = getCachedChannelGroups('srv-1', channels);
  const second = getCachedChannelGroups('srv-1', channels);
  assert.equal(second, first, 'same (server, version) reuses the cached grouping');
  assert.equal(getChannelStateVersion(), before, 'reads never advance the version');

  const changed = makeChannels(3, 2, 1);
  bumpChannelStateVersion();
  assert.notEqual(getChannelStateVersion(), before);
  const third = getCachedChannelGroups('srv-1', changed);
  assert.notEqual(third, first, 'a mutation advances the version and invalidates the entry');
  assert.equal(third.categories.length, 3, 'the new grouping reflects the new state');
});

test('server id is part of the key: two servers cannot share a grouping', () => {
  clearChannelListMemo();
  const a = makeChannels(1, 2, 1);
  const b = makeChannels(2, 1, 0);
  const groupsA = getCachedChannelGroups('srv-a', a);
  const groupsB = getCachedChannelGroups('srv-b', b);
  assert.notEqual(groupsA, groupsB);
  assert.notDeepEqual(ids(groupsA.categories), ids(groupsB.categories));
  assert.equal(getCachedChannelGroups('srv-a', a), groupsA, 'interleaved reads still hit');
  assert.equal(getCachedChannelGroups('srv-b', b), groupsB, 'interleaved reads still hit');
});

test('memo is bounded and evicts least-recently-used entries', () => {
  clearChannelListMemo();
  assert.ok(CHANNEL_LIST_MEMO_CAP > 0);
  const channels = makeChannels(1, 1, 0);

  // Keep the version fixed and vary only the server id so every insert gets a
  // distinct key — this isolates the LRU behaviour from version invalidation.
  const refs = new Map();
  for (let i = 0; i < CHANNEL_LIST_MEMO_CAP - 1; i += 1) {
    const id = `srv-${i}`;
    refs.set(id, getCachedChannelGroups(id, channels));
  }
  assert.equal(channelListMemoSize(), CHANNEL_LIST_MEMO_CAP - 1, 'fill to one below the cap');

  // Touch srv-0, then srv-(CAP-2): srv-1 becomes the least-recently-used entry.
  getCachedChannelGroups('srv-0', channels);
  const hotId = `srv-${CHANNEL_LIST_MEMO_CAP - 2}`;
  getCachedChannelGroups(hotId, channels);

  getCachedChannelGroups('srv-new-a', channels);
  getCachedChannelGroups('srv-new-b', channels); // evicts the cold srv-1 entry
  assert.equal(channelListMemoSize(), CHANNEL_LIST_MEMO_CAP, 'cap enforced on overflow');
  assert.equal(getCachedChannelGroups(hotId, channels), refs.get(hotId),
    'recently used entry survived');
  assert.notEqual(getCachedChannelGroups('srv-1', channels), refs.get('srv-1'),
    'least-recently-used entry was evicted and recomputed');
});

test('empty bucket is shared and immutable', () => {
  const empty = emptyChannelBucket();
  assert.equal(empty.length, 0);
  assert.ok(Object.isFrozen(empty));
  assert.equal(emptyChannelBucket(), empty);
});

test('repeated renders avoid the per-render filter passes (before vs after)', () => {
  clearChannelListMemo();
  const channels = makeChannels(4, 6, 5);
  const renders = 200;

  const afterStats = { visits: 0 };
  {
    const stats = { channelVisits: 0 };
    deriveChannelGroups(channels, stats);
    afterStats.visits += stats.channelVisits;
    const first = getCachedChannelGroups('bench', channels);
    for (let i = 1; i < renders; i += 1) {
      assert.equal(getCachedChannelGroups('bench', channels), first, 'unchanged state -> memo hit');
    }
  }

  const beforeStats = { visits: 0 };
  for (let i = 0; i < renders; i += 1) {
    legacyGrouping(channels, beforeStats);
  }

  assert.ok(beforeStats.visits > 0);
  assert.ok(afterStats.visits > 0, 'the first render still derives the grouping');
  assert.ok(
    afterStats.visits * 20 < beforeStats.visits,
    `memo did far less work: ${afterStats.visits} vs ${beforeStats.visits} visits`,
  );
});
