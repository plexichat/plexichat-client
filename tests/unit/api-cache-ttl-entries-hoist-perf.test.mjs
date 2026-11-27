// Scalar regression for the API-cache TTL prefix-entry hoist.
// `_getCacheTTL()` is a hot lookup (once per warmCache call and once per
// restored persistent entry); the old body rebuilt `Object.entries(_cacheTTL)`
// on every call. It is now one lazily built frozen table, invalidated when
// configureCacheTTL() really changes the config. Build counts, identity, and
// TTL decisions only -- no DOM, no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  _getCacheTTL,
  configureCacheTTL,
  getTtlPrefixEntries,
  _ttlEntriesStats,
  _resetTtlEntryCache,
} = await import('../../src/js/api/cache.js');

test('TTL prefix entries are built once across many lookups', () => {
  _resetTtlEntryCache();
  assert.equal(_ttlEntriesStats.builds, 0);
  const first = getTtlPrefixEntries();
  assert.equal(_ttlEntriesStats.builds, 1);
  assert.equal(Object.isFrozen(first), true);

  for (let i = 0; i < 5000; i += 1) {
    _getCacheTTL(`/channels/${i}`);
  }
  assert.equal(_ttlEntriesStats.builds, 1,
    '5000 hot lookups must not rebuild the entry table');
  assert.equal(Object.is(getTtlPrefixEntries(), first), true,
    'all lookups share the same frozen prefix table');
});

test('shared entries keep exact / prefix / default / poisoned-key semantics', () => {
  _resetTtlEntryCache();
  assert.equal(_getCacheTTL('/users/@me'), 60000);
  assert.equal(_getCacheTTL('/users/@me/features'), 60000);
  assert.equal(_getCacheTTL('/servers/123'), 60000);
  assert.equal(_getCacheTTL('/health'), 30000);
  assert.equal(_getCacheTTL('/version'), 600000);
  assert.equal(_getCacheTTL('/status'), 10000);
  assert.equal(_getCacheTTL('/unknown/thing'), 60000);
  assert.equal(_getCacheTTL(123), 60000);
  assert.equal(_getCacheTTL('constructor'), 60000);
  assert.equal(_getCacheTTL('__proto__'), 60000);
  assert.equal(_ttlEntriesStats.builds, 1);
});

test('configureCacheTTL invalidates the snapshot only on a real change', () => {
  _resetTtlEntryCache();
  assert.equal(_getCacheTTL('/custom/thing'), 60000);
  configureCacheTTL({ '/custom/': 45000 });
  assert.equal(_getCacheTTL('/custom/thing'), 45000,
    'newly configured prefix TTL is honoured after invalidation');
  assert.equal(_ttlEntriesStats.builds, 2, 'one real config change rebuilds once');

  _resetTtlEntryCache();
  assert.equal(_getCacheTTL('/anything'), 60000);
  configureCacheTTL({ '__proto__': { polluted: true }, 'constructor': 1, 'rejected': 'nope' });
  assert.equal(_ttlEntriesStats.builds, 1, 'ignored keys must not invalidate the table');
});
