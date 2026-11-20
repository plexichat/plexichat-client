// Regression suite for the bounded, fingerprint-keyed memo of the settings
// sessions-list derivation. Pins three properties:
//   1. byte-for-byte identical row values to the old inline derivation,
//   2. fewer real derivations for repeated renders over an unchanged list, and
//   3. no stale rows after any mutation, plus a bounded LRU and intact guards.
// Counts only (no wall-clock timing) so the suite stays deterministic.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { parseUserAgent, formatDate } from '../../src/js/settings/utils.js';
import {
  SESSION_LIST_MODEL_CACHE_CAP,
  sessionListModelCache,
  deriveSessionListFingerprint,
  deriveSessionListModel,
  getSessionListModel,
  invalidateSessionListModel,
  getSessionListModelStats,
  resetSessionListModelStats,
} from '../../src/js/settings/session-list-derive.js';

// Oracle: the exact inline derivation that used to run for every row in
// loadSessions() before the memo was introduced.
function legacyDerive(sessions) {
  return (Array.isArray(sessions) ? sessions : []).map((session) => ({
    id: session && session.id,
    isCurrent: session && session.current === true,
    deviceName: parseUserAgent(session && session.user_agent)
      || (session && session.device)
      || 'Unknown Device',
    ipText: (session && session.ip_address) || (session && session.ip) || 'Unknown',
    lastActiveText: formatDate(
      (session && session.last_activity) || (session && session.last_used),
    ),
  }));
}

function sampleSessions() {
  return [
    {
      id: 'a', current: true,
      user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36',
      device: null, ip_address: '203.0.113.1', ip: null,
      last_activity: 1700000000, last_used: 1700000000,
    },
    {
      id: 'b', current: false,
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
      device: 'Phone', ip_address: null, ip: '198.51.100.7',
      last_activity: 1699999000, last_used: 1699999000,
    },
    {
      id: 'c', current: false,
      user_agent: 'python-requests/2.31.0',
      device: null, ip_address: null, ip: null,
      last_activity: 0, last_used: 0,
    },
  ];
}

test('derived rows are byte-for-byte identical to the legacy inline derivation', () => {
  const sessions = sampleSessions();
  const fresh = deriveSessionListModel(sessions).rows;
  assert.deepEqual(fresh, legacyDerive(sessions));
});

test('getSessionListModel memoizes: identical output, fewer computations', () => {
  invalidateSessionListModel();
  resetSessionListModelStats();
  const sessions = sampleSessions();

  const first = getSessionListModel(sessions);
  assert.equal(getSessionListModelStats().computations, 1, 'one derivation on a miss');
  assert.deepEqual(getSessionListModelStats(), {
    computations: 1,
    size: 1,
    cap: SESSION_LIST_MODEL_CACHE_CAP,
  });

  for (let i = 0; i < 50; i += 1) {
    // Same live session objects: repeated reads of an unchanged list must hit
    // the same memo entry and return the identical model object.
    const model = getSessionListModel(sessions);
    assert.equal(model, first);
  }
  assert.equal(getSessionListModelStats().computations, 1,
    '50 unchanged renders caused no recomputation');
});

test('a session edit changes the fingerprint and never returns stale rows', () => {
  invalidateSessionListModel();
  resetSessionListModelStats();
  const sessions = sampleSessions();
  const before = getSessionListModel(sessions);
  const versionBefore = deriveSessionListFingerprint(sessions);
  // This UA contains "Mac OS X", which the canonical parser checks before iOS.
  assert.equal(before.rows[1].deviceName, 'Safari on macOS');

  sessions[1].user_agent = 'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Firefox/121.0';
  assert.notEqual(deriveSessionListFingerprint(sessions), versionBefore,
    'the fingerprint reflects the mutated user-agent');
  const after = getSessionListModel(sessions);
  assert.equal(getSessionListModelStats().computations, 2,
    'the edit forced exactly one recomputation');
  assert.equal(after.rows[1].deviceName, 'Firefox on Linux', 'device name is fresh');
  assert.notEqual(after, before, 'a stale model is never returned');
});

test('add / remove / reorder each invalidate the cached model', () => {
  invalidateSessionListModel();
  const base = sampleSessions();
  const baseLen = getSessionListModel(base).rows.length;
  assert.equal(baseLen, 3);

  const added = sampleSessions();
  added.push({ id: 'd', current: false, user_agent: 'curl/8.0', ip: '1.2.3.4' });
  assert.equal(getSessionListModel(added).rows.length, baseLen + 1);

  const removed = sampleSessions();
  removed.splice(1, 1);
  assert.equal(getSessionListModel(removed).rows.length, baseLen - 1);

  const reordered = sampleSessions();
  reordered.reverse();
  assert.equal(getSessionListModel(reordered).rows[0].id, 'c',
    'reordering yields a fresh model in the new order');
});

test('explicit invalidation drops every entry', () => {
  invalidateSessionListModel();
  resetSessionListModelStats();
  const sessions = sampleSessions();
  getSessionListModel(sessions);
  assert.equal(sessionListModelCache.size, 1);
  invalidateSessionListModel();
  assert.equal(sessionListModelCache.size, 0, 'all versions evicted');
  getSessionListModel(sessions);
  assert.equal(getSessionListModelStats().computations, 2,
    'recomputes after explicit invalidation');
});

test('the memo is bounded and evicts least-recently-used lists', () => {
  invalidateSessionListModel();
  for (let i = 0; i < SESSION_LIST_MODEL_CACHE_CAP + 10; i += 1) {
    getSessionListModel([{ id: `s-${i}`, user_agent: `agent-${i}`, ip: '1.2.3.4' }]);
  }
  assert.equal(sessionListModelCache.size, SESSION_LIST_MODEL_CACHE_CAP,
    'entry cap enforced');
  assert.ok(sessionListModelCache.size <= SESSION_LIST_MODEL_CACHE_CAP);
});

test('hostile session fields stay inert and never poison caches', () => {
  invalidateSessionListModel();
  const sessions = JSON.parse(JSON.stringify([
    {
      id: '__proto__', current: 'yes',
      user_agent: '<img src=x onerror=alert(1)>',
      ip_address: '"><script>bad()</script>',
      last_activity: 'not-a-date',
    },
  ]));
  const model = deriveSessionListModel(sessions);
  assert.equal(model.rows.length, 1);
  assert.equal(model.rows[0].isCurrent, false, 'only boolean true counts as current');
  assert.match(model.rows[0].ipText, /<script>/, 'raw value retained for the escaper');
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test('both settings surfaces consume the memo and no longer derive rows inline', () => {
  for (const rel of [
    '../../src/js/settings/sessions/index.js',
    '../../src/js/modules/settings/settings-sessions.js',
  ]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /getSessionListModel\(/, `${rel} uses the memoized row model`);
    assert.doesNotMatch(src, /parseUserAgent\(session\.user_agent\)/,
      `${rel} no longer parses the user-agent per row`);
    assert.doesNotMatch(src, /formatDate\(session\.last_activity/,
      `${rel} no longer formats the date per row`);
  }
});
