// Security regressions for the response cache:
//  - a tampered localStorage snapshot must not defeat the per-endpoint TTL
//  - server-supplied ETag strings must not grow the bounded map without limit
//  - byte-footprint accounting must be numeric so the byte cap is observable

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const cache = await import('../../src/js/api/cache.js');

function reset() {
    cache.invalidateCache().catch(() => {});
    cache.cancelScheduledPersistentSave();
    cache._cache.clear();
    cache._etagCache.clear();
    localStorage.removeItem('plexichat_api_cache');
}

test('a poisoned snapshot cannot pin an auth entry beyond one endpoint TTL', () => {
    reset();
    const now = Date.now();
    const envelope = {
        version: cache.cacheVersion,
        timestamp: now,
        data: {
            'GET:/users/@me/settings': {
                data: { theme: 'dark' },
                // Attacker-controlled: far-future expiry with a fresh timestamp.
                expires: now + 10 * 365 * 24 * 60 * 60 * 1000,
                size: 100,
            },
        },
    };
    localStorage.setItem('plexichat_api_cache', JSON.stringify(envelope));
    cache._loadPersistentCache();

    const entry = cache._cache.get('GET:/users/@me/settings');
    assert.ok(entry, 'the valid part of the snapshot is still restored');
    assert.ok(entry.expires > Date.now(), 'the entry is fresh');
    assert.ok(
        entry.expires <= Date.now() + 60000 + 5000,
        `expiry ${entry.expires} exceeds the 60s /users/@me/settings TTL`,
    );
    reset();
});

test('oversized server-supplied ETags are refused while normal ones are kept', () => {
    reset();
    cache._setEtagCache('GET:/oversized', 'x'.repeat(cache.MAX_ETAG_CHARS + 1));
    assert.equal(cache._etagCache.has('GET:/oversized'), false, 'huge ETag dropped');
    cache._setEtagCache('GET:/normal', '"a-normal-etag"');
    assert.equal(cache._getEtagCache('GET:/normal'), '"a-normal-etag"');
    reset();
});

test('getCacheStats reports a finite byte footprint', () => {
    reset();
    cache._setCache('GET:/bytes', { blob: 'a'.repeat(100) }, 60000);
    cache.cancelScheduledPersistentSave();
    const stats = cache.getCacheStats();
    assert.equal(Number.isFinite(stats.bytes), true, 'bytes is numeric, not NaN');
    assert.ok(stats.bytes > 0, 'bytes reflects the cached payload');
    reset();
});
