// The response cache had a FIFO entry cap: a hot key was evicted simply
// because it was inserted first, and a few huge responses could fill the cap.
// It now evicts least-recently-used first, drops expired entries, and respects
// an approximate byte bound as well as the entry count.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;

const cache = await import('../../src/js/api/cache.js');

function reset(limits) {
    cache.invalidateCache().catch(() => {});
    cache.configureCacheLimits({ entries: 5, bytes: cache.MAX_CACHE_BYTES, ...limits });
    cache.cancelScheduledPersistentSave();
}

test('a read promotes a key to MRU; the least-recently-used key is evicted', () => {
    reset();
    for (let i = 0; i < 5; i++) cache._setCache('GET:/k' + i, { i }, 60000);
    cache._getCached('GET:/k0'); // k0 becomes most-recently-used
    cache.cancelScheduledPersistentSave();
    cache._setCache('GET:/k5', { i: 5 }, 60000);
    cache._setCache('GET:/k6', { i: 6 }, 60000);
    cache.cancelScheduledPersistentSave();

    assert.equal(cache._cache.has('GET:/k0'), true, 'touched key survives');
    assert.equal(cache._cache.has('GET:/k1'), false, 'LRU key evicted first');
    assert.equal(cache._cache.has('GET:/k2'), false, 'next LRU key evicted');
    assert.equal(cache._cache.has('GET:/k5'), true);
    assert.equal(cache._cache.has('GET:/k6'), true);
    assert.ok(cache.getCacheStats().lruEvictions >= 2);
});

test('expired entries are evicted on trim and counted separately', () => {
    reset();
    cache._setCache('GET:/expired', { x: 1 }, 60000);
    cache.cancelScheduledPersistentSave();
    cache._cache.get('GET:/expired').expires = 0;
    const before = cache.getCacheStats().expiredEvictions;
    cache.cleanupCache();
    assert.equal(cache._cache.has('GET:/expired'), false);
    assert.equal(cache.getCacheStats().expiredEvictions, before + 1);
});

test('the byte bound evicts large snapshots even under the entry cap', () => {
    reset({ bytes: 1000 });
    cache._setCache('GET:/big1', { blob: 'a'.repeat(200) }, 60000); // ~400 bytes
    cache._setCache('GET:/big2', { blob: 'b'.repeat(200) }, 60000);
    cache._setCache('GET:/big3', { blob: 'c'.repeat(200) }, 60000);
    cache.cancelScheduledPersistentSave();
    const stats = cache.getCacheStats();
    assert.ok(stats.bytes <= 1000, `byte footprint ${stats.bytes} exceeds bound`);
    assert.ok(stats.totalEntries < 3, 'large entries were evicted to respect the bound');
    reset({ bytes: cache.MAX_CACHE_BYTES });
});

test('ETag cache keeps hot keys MRU across truncation', () => {
    reset();
    for (let i = 0; i < 5; i++) cache._setEtagCache('GET:/e' + i, 'v' + i);
    assert.equal(cache._getEtagCache('GET:/e0'), 'v0');
    for (let i = 5; i < 8; i++) cache._setEtagCache('GET:/e' + i, 'v' + i);
    assert.equal(cache._etagCache.has('GET:/e0'), true, 'touched etag survived');
    assert.equal(cache._etagCache.has('GET:/e1'), false, 'cold etag evicted');
});
