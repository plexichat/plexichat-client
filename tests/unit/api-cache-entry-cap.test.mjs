// The in-memory response cache and ETag cache were unbounded Maps keyed by
// request URL / server ETag. A caller that can drive requests to many distinct
// endpoints (or a server rotating buckets/ETags) grew them without limit.
// Both maps must be capped so old entries are evicted.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;

const cache = await import('../../src/js/api/cache.js');

test('response cache is capped at MAX_CACHE_ENTRIES', () => {
    for (let i = 0; i < cache.MAX_CACHE_ENTRIES + 50; i++) {
        cache._setCache(`GET:/probe/${i}`, { i }, 60000);
    }
    assert.ok(cache._cache.size <= cache.MAX_CACHE_ENTRIES,
        `cache size ${cache._cache.size} exceeds cap ${cache.MAX_CACHE_ENTRIES}`);
    assert.ok(cache._cache.has('GET:/probe/' + (cache.MAX_CACHE_ENTRIES + 49)),
        'newest entry retained');
    cache.cancelScheduledPersistentSave();
});

test('ETag cache is capped at MAX_CACHE_ENTRIES', () => {
    for (let i = 0; i < cache.MAX_CACHE_ENTRIES + 50; i++) {
        cache._setEtagCache(`GET:/probe/${i}`, `etag-${i}`);
    }
    assert.ok(cache._etagCache.size <= cache.MAX_CACHE_ENTRIES,
        `etag cache size ${cache._etagCache.size} exceeds cap ${cache.MAX_CACHE_ENTRIES}`);
    assert.equal(cache._etagCache.get('GET:/probe/' + (cache.MAX_CACHE_ENTRIES + 49)),
        'etag-' + (cache.MAX_CACHE_ENTRIES + 49));
});
