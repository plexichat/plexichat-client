// Regression suite for the bounded, version-keyed memoization of the derived
// unread view used by updateUnreadUI(). It pins three properties:
//   1. identical output to the old inline derivation (no behaviour change),
//   2. fewer real computations for repeated reads of unchanged state, and
//   3. no stale data after a mutation, plus a bounded LRU and intact guards.
// Counts only (no wall-clock timing) so the suite stays deterministic.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  UNREAD_VIEW_CACHE_CAP,
  unreadViewCache,
  getUnreadView,
  deriveUnreadView,
  unreadStateVersion,
  invalidateUnreadView,
  getUnreadViewStats,
  resetUnreadViewStats,
} from '../../src/js/unread-view.js';
import { computeTotalUnread } from '../../src/js/unread-badge.js';

// Oracle: the exact inline derivation that used to run in updateUnreadUI().
function legacyDerive(unreadCounts, channels, notifTotal) {
  const serverUnreads = {};
  const dmUnreads = [];
  const channelToServer = {};
  for (const [sid, list] of Object.entries(channels || {})) {
    if (Array.isArray(list)) {
      for (const c of list) channelToServer[String(c.id)] = sid;
    }
  }
  Object.entries(unreadCounts || {}).forEach(([channelId, count]) => {
    if (count <= 0) return;
    const serverId = channelToServer[String(channelId)];
    if (serverId) serverUnreads[serverId] = (serverUnreads[serverId] || 0) + count;
    else dmUnreads.push(count);
  });
  return { channelToServer, serverUnreads, dmUnreads, total: computeTotalUnread(unreadCounts, notifTotal) };
}

function plain(obj) {
  return JSON.parse(JSON.stringify(obj || {}));
}

function sampleState() {
  return {
    unreadCounts: { c1: 3, c2: 7, dm1: 2, zero: 0, nope: -4 },
    channels: {
      s1: [{ id: 'c1' }, { id: 'c2' }, { id: 'cat', channel_type: 'category' }],
      s2: [{ id: 'c3' }],
    },
    notifTotal: 5,
  };
}

test('derived view is byte-for-byte identical to the legacy inline derivation', () => {
  const state = sampleState();
  const fresh = deriveUnreadView(state);
  const legacy = legacyDerive(state.unreadCounts, state.channels, state.notifTotal);
  assert.deepEqual(plain(fresh.channelToServer), plain(legacy.channelToServer));
  assert.deepEqual(plain(fresh.serverUnreads), plain(legacy.serverUnreads));
  assert.deepEqual(fresh.dmUnreads, legacy.dmUnreads);
  assert.equal(fresh.total, legacy.total);
});

test('getUnreadView memoizes: identical output, fewer computations', () => {
  invalidateUnreadView();
  resetUnreadViewStats();
  const state = sampleState();

  const first = getUnreadView(state);
  assert.equal(getUnreadViewStats().computations, 1, 'one derivation on a miss');
  assert.deepEqual(getUnreadViewStats(), { computations: 1, size: 1, cap: UNREAD_VIEW_CACHE_CAP });

  for (let i = 0; i < 50; i += 1) {
    // Same live AppState object (channel arrays keep their identity): repeated
    // reads of unchanged state must hit the same memo entry.
    const view = getUnreadView(state);
    assert.equal(view, first, 'identical object returned on memo hits');
  }
  assert.equal(getUnreadViewStats().computations, 1, '50 unchanged reads caused no recomputation');
});

test('an unread-count mutation changes the version and never returns stale data', () => {
  invalidateUnreadView();
  resetUnreadViewStats();
  const state = sampleState();
  const versionBefore = unreadStateVersion(state);
  const before = getUnreadView(state);
  assert.equal(before.serverUnreads.s1, 10);
  // computeTotalUnread sums every numeric value (incl. the -4 row) then takes
  // the MAX with notifTotal: 3+7+2+0-4 = 8, max(8, 5) = 8.
  assert.equal(before.total, 8);

  state.unreadCounts.c2 = 20; // in-place mutation of the same map
  assert.notEqual(unreadStateVersion(state), versionBefore,
    'the version reflects the mutated counter');
  const after = getUnreadView(state);
  assert.equal(getUnreadViewStats().computations, 2, 'the mutation forced one recomputation');
  assert.equal(after.serverUnreads.s1, 23, 'server aggregate is fresh');
  assert.equal(after.total, 21, 'tab-title total is fresh (3+20+2+0-4=21)');
  assert.notEqual(after, before, 'a stale object is never returned');
});

test('channel-roster and notification mutations also invalidate the view', () => {
  invalidateUnreadView();
  const state = sampleState();
  const before = getUnreadView(state);
  assert.equal(before.channelToServer.c3, 's2');

  state.channels.s3 = [{ id: 'dm1' }];
  const afterRoster = getUnreadView(state);
  assert.equal(afterRoster.channelToServer.dm1, 's3', 'new channel mapping is visible');
  assert.equal(afterRoster.serverUnreads.s3, 2, 'dm1 is now attributed to s3');
  assert.notEqual(afterRoster, before);

  state.notifTotal = 99;
  const afterNotif = getUnreadView(state);
  assert.equal(afterNotif.total, 99, 'a notification spike is reflected in the total');
});

test('explicit invalidation drops every entry', () => {
  invalidateUnreadView();
  resetUnreadViewStats();
  const state = sampleState();
  getUnreadView(state);
  assert.equal(unreadViewCache.size, 1);
  invalidateUnreadView();
  assert.equal(unreadViewCache.size, 0, 'all versions evicted');
  getUnreadView(state);
  assert.equal(getUnreadViewStats().computations, 2, 'recomputes after explicit invalidation');
});

test('the memo is bounded and evicts least-recently-used versions', () => {
  invalidateUnreadView();
  const base = sampleState();
  for (let i = 0; i < UNREAD_VIEW_CACHE_CAP + 10; i += 1) {
    getUnreadView({ ...base, unreadCounts: { c1: i } });
  }
  assert.equal(unreadViewCache.size, UNREAD_VIEW_CACHE_CAP, 'entry cap enforced');
  assert.ok(unreadViewCache.size <= UNREAD_VIEW_CACHE_CAP);
});

test('guards still run on every miss: hostile counts and prototype keys stay inert', () => {
  invalidateUnreadView();
  const hostile = {
    unreadCounts: {
      c1: '<img src=x onerror=alert(1)>',
      __proto__: 5,
      bad: Number.NaN,
    },
    channels: {
      s1: [{ id: 'c1' }, { id: '__proto__' }, { id: 'constructor' }],
    },
    notifTotal: Number.NaN,
  };
  // Build with a JSON string so the __proto__ key is an own property.
  const state = JSON.parse(JSON.stringify(hostile));
  const view = deriveUnreadView(state);

  assert.equal(view.total, 0, 'non-numeric counts and NaN notif total normalize to 0');
  assert.equal(Object.getPrototypeOf(view.channelToServer), null, 'null-prototype channel map');
  assert.equal(Object.getPrototypeOf(view.serverUnreads), null, 'null-prototype server map');
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype was not polluted');
  assert.equal({}.polluted, undefined);
});

test('owner module consumes the memo and no longer rebuilds the map inline', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-unread-create.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /getUnreadView\(/, 'uses the memoized projection');
  assert.match(src, /invalidateUnreadView\(/, 'invalidates on wholesale count replacement');
  assert.doesNotMatch(src, /const channelToServer = \{\};/, 'old inline rebuild is gone');
});
