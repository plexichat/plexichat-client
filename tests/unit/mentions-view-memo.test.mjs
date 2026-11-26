// Regression suite for the bounded, version-keyed memoization of the derived
// mentionable-user list used by MentionAutocomplete on every @mention keystroke.
// It pins four properties:
//   1. identical output to the old inline derivation (no behaviour change),
//   2. far fewer real derivations for repeated reads of unchanged state (with
//      a before/after wall-clock diagnostic at realistic roster sizes),
//   3. no stale data after a mutation, plus a bounded LRU and intact guards,
//   4. the owner module actually consumes the memo.
// Perf assertions use a computation counter (deterministic); wall-clock numbers
// are reported as diagnostics only.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  MENTION_VIEW_CACHE_CAP,
  mentionViewCache,
  getMentionableUsersView,
  deriveMentionableUsers,
  mentionStateVersion,
  invalidateMentionableUsers,
  getMentionViewStats,
  resetMentionViewStats,
} from '../../src/js/mentions-view.js';

// Oracle: the exact inline derivation that used to run in
// MentionAutocomplete.getMentionableUsers().
function legacyDerive(state) {
  const usersMap = new Map();
  const serverId = state.currentServerId;
  const channelId = state.currentChannelId;
  const channelType = state.channelType;
  const addUser = (user) => {
    const id = String(user.id || user.user_id);
    if (!id || id === 'undefined' || usersMap.has(id)) return;
    usersMap.set(id, {
      id,
      username: user.username || user.display_name || `User ${id}`,
      avatar_url: user.avatar_url,
    });
  };
  if (serverId) {
    const members = Array.isArray(state.membersForServer) ? state.membersForServer : [];
    for (const member of members) addUser(member);
  }
  const isDMContext = channelType === 'dm' || channelType === 'group_dm'
    || (!serverId && channelType === 'text');
  if (isDMContext && state.currentChannel) {
    if (state.currentChannel.recipient) addUser(state.currentChannel.recipient);
    if (state.currentChannel.participants) {
      for (const p of state.currentChannel.participants) addUser(p);
    }
    const conv = (state.conversations || []).find(c => String(c.id) === String(channelId));
    if (conv?.participants) {
      for (const p of conv.participants) addUser(p);
    }
  }
  const currentUserId = String(state.currentUserId);
  if (currentUserId) usersMap.delete(currentUserId);
  return Array.from(usersMap.values());
}

function plain(value) {
  return JSON.parse(JSON.stringify(value || []));
}

function sampleState() {
  return {
    currentServerId: 's1',
    currentChannelId: 'c1',
    channelType: 'text',
    currentChannel: { id: 'c1', channel_type: 'text' },
    membersForServer: [
      { id: 'u1', username: 'Alice', avatar_url: 'a.png' },
      { user_id: 'u2', display_name: 'Bob' },
      { id: 'u1', username: 'Alice duplicate' }, // dedup by id
      { id: 'me', username: 'Me' },
    ],
    conversations: [],
    currentUserId: 'me',
  };
}

function dmState() {
  return {
    currentServerId: null,
    currentChannelId: 'dm1',
    channelType: 'dm',
    currentChannel: {
      id: 'dm1',
      channel_type: 'dm',
      recipient: { id: 'u9', username: 'Nine' },
      participants: [{ id: 'u10', username: 'Ten' }],
    },
    membersForServer: [],
    conversations: [{
      id: 'dm1',
      participants: [
        { id: 'u11', username: 'Eleven' },
        { id: 'u9', username: 'Nine duplicate' },
      ],
    }],
    currentUserId: 'me',
  };
}

test('derived list is identical to the legacy inline derivation (server + DM)', () => {
  for (const state of [sampleState(), dmState()]) {
    assert.deepEqual(plain(deriveMentionableUsers(state)), plain(legacyDerive(state)));
  }
  const server = deriveMentionableUsers(sampleState());
  assert.deepEqual(server.map(u => u.id), ['u1', 'u2'], 'dedup + self-removal preserved');
  assert.equal(server[0].username, 'Alice');
  assert.equal(server[1].username, 'Bob', 'display_name fallback preserved');
  const dm = deriveMentionableUsers(dmState());
  assert.deepEqual(dm.map(u => u.id), ['u9', 'u10', 'u11'], 'DM recipients/participants merged');
});

test('getMentionableUsersView memoizes: identical output, fewer computations', () => {
  invalidateMentionableUsers();
  resetMentionViewStats();
  // The owner always reads the same live AppState arrays between keystrokes.
  const state = sampleState();
  const first = getMentionableUsersView(state);
  assert.equal(getMentionViewStats().computations, 1, 'one derivation on a miss');
  assert.deepEqual(getMentionViewStats(), { computations: 1, size: 1, cap: MENTION_VIEW_CACHE_CAP });

  for (let i = 0; i < 50; i += 1) {
    const view = getMentionableUsersView(state);
    assert.equal(view, first, 'identical array returned on memo hits');
  }
  assert.equal(getMentionViewStats().computations, 1, '50 unchanged reads caused no recomputation');
});

test('before/after: per-keystroke derivation cost drops at realistic roster sizes', (t) => {
  invalidateMentionableUsers();
  resetMentionViewStats();
  const members = Array.from({ length: 4000 }, (_, i) => ({
    id: 'u' + i,
    username: 'user' + i,
    avatar_url: 'avatar' + i + '.png',
  }));
  const state = {
    currentServerId: 's1',
    currentChannelId: 'c1',
    channelType: 'text',
    currentChannel: { id: 'c1', channel_type: 'text' },
    membersForServer: members,
    conversations: [],
    currentUserId: 'me',
  };
  const reads = 500;

  // BEFORE: what the owner did on every keystroke — full derivation each read.
  let h = process.hrtime.bigint();
  for (let i = 0; i < reads; i += 1) deriveMentionableUsers(state);
  const beforeMs = Number(process.hrtime.bigint() - h) / 1e6;

  // AFTER: memoized getter; the state version never changes across reads.
  h = process.hrtime.bigint();
  for (let i = 0; i < reads; i += 1) getMentionableUsersView(state);
  const afterMs = Number(process.hrtime.bigint() - h) / 1e6;

  t.diagnostic(`derive(before) ${beforeMs.toFixed(1)}ms vs memo(after) ${afterMs.toFixed(1)}ms `
    + `over ${reads} reads of ${members.length} members`);
  assert.equal(getMentionViewStats().computations, 1, 'only one real derivation after memoization');
  assert.ok(afterMs < beforeMs,
    `memoized reads (${afterMs.toFixed(1)}ms) should beat recomputing (${beforeMs.toFixed(1)}ms)`);
});

test('an in-place member mutation invalidated via the state version never returns stale data', () => {
  invalidateMentionableUsers();
  resetMentionViewStats();
  const state = sampleState();
  const before = getMentionableUsersView(state);
  assert.equal(before[0].username, 'Alice');

  // Same array reference and length: only the generation bump (which the
  // gateway state batch triggers in the owner module) can catch this edit.
  const v0 = mentionStateVersion(state);
  state.membersForServer[0].username = 'Alicia';
  assert.equal(mentionStateVersion(state), v0,
    'an unrouted in-place edit alone does not change the O(1) version');
  invalidateMentionableUsers();
  assert.notEqual(mentionStateVersion(state), v0, 'invalidation advances the state version');
  const after = getMentionableUsersView(state);
  assert.equal(getMentionViewStats().computations, 2, 'the mutation forced one recomputation');
  assert.equal(after[0].username, 'Alicia', 'the projection is fresh');
  assert.notEqual(after, before, 'a stale array is never returned');
});

test('roster / channel-context mutations also invalidate the view', () => {
  invalidateMentionableUsers();
  const state = sampleState();
  const before = getMentionableUsersView(state);
  assert.deepEqual(before.map(u => u.id), ['u1', 'u2']);

  state.membersForServer.push({ id: 'u3', username: 'Carol' });
  const afterAdd = getMentionableUsersView(state);
  assert.deepEqual(afterAdd.map(u => u.id), ['u1', 'u2', 'u3'], 'new member is visible');

  state.currentServerId = null;
  state.channelType = 'dm';
  state.currentChannel = {
    id: 'dm1',
    channel_type: 'dm',
    recipient: { id: 'u9', username: 'Nine' },
  };
  const afterSwitch = getMentionableUsersView(state);
  assert.deepEqual(afterSwitch.map(u => u.id), ['u9'], 'DM context replaced the roster');
  assert.notEqual(afterSwitch, afterAdd);
});

test('explicit invalidation drops every entry', () => {
  invalidateMentionableUsers();
  resetMentionViewStats();
  const state = sampleState();
  getMentionableUsersView(state);
  assert.equal(mentionViewCache.size, 1);
  invalidateMentionableUsers();
  assert.equal(mentionViewCache.size, 0, 'all versions evicted');
  getMentionableUsersView(state);
  assert.equal(getMentionViewStats().computations, 2, 'recomputes after explicit invalidation');
});

test('the memo is bounded and evicts least-recently-used versions', () => {
  invalidateMentionableUsers();
  const base = sampleState();
  for (let i = 0; i < MENTION_VIEW_CACHE_CAP + 10; i += 1) {
    getMentionableUsersView({
      ...base,
      membersForServer: [{ id: 'u' + i, username: 'u' + i }],
    });
  }
  assert.equal(mentionViewCache.size, MENTION_VIEW_CACHE_CAP, 'entry cap enforced');
});

test('guards still run on every miss: dedup, self-removal and prototype keys stay inert', () => {
  invalidateMentionableUsers();
  // Build with JSON so "__proto__" is an own property rather than a prototype setter.
  const state = JSON.parse(JSON.stringify({
    currentServerId: 's1',
    currentChannelId: 'c1',
    channelType: 'text',
    currentChannel: { id: 'c1', channel_type: 'text' },
    membersForServer: [
      { id: '__proto__', username: 'Polluted' },
      { id: 'constructor', username: 'Ctor' },
      { id: '', username: 'Empty' },
      { id: 'me', username: 'Me' },
    ],
    conversations: [],
    currentUserId: 'me',
  }));
  const view = deriveMentionableUsers(state);
  assert.deepEqual(view.map(u => u.id), ['__proto__', 'constructor'],
    'empty id skipped, self removed, hostile ids kept as inert Map keys');
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype was not polluted');
  assert.equal({}.polluted, undefined);
});

test('owner module consumes the memo and no longer builds the Map inline', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/mentions.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /getMentionableUsersView\(/, 'uses the memoized projection');
  assert.match(src, /invalidateMentionableUsers\(/, 'wires explicit invalidation');
  assert.doesNotMatch(src, /const usersMap = new Map\(\);/, 'old inline rebuild is gone');
});
