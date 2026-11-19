// Regression: finite-but-enormous TTLs are a cache-poisoning vector, not a
// harmless config choice. `configureCacheTTL` is a public runtime hook and can
// be fed server-supplied data; without an upper bound a value such as 1e12
// pinned the short auth-sensitive F9 entries (/users/@me, /servers, ...), so a
// rolled/expired cookie kept being served a stale cached body and the forced
// revalidation those short TTLs exist for never happened. The cap is also
// enforced on the direct _setCache path so a poisoned caller cannot smuggle a
// never-expiring entry past the config validator.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;

const cache = await import('../../src/js/api/cache.js');

const DEFAULT_TTL = 60000;
const ORIGINAL_TTL = { ...cache._cacheTTL };

function reset() {
    cache.invalidateCache().catch(() => {});
    cache.cancelScheduledPersistentSave();
    cache._cache.clear();
    cache._etagCache.clear();
    Object.keys(cache._cacheTTL).forEach((k) => delete cache._cacheTTL[k]);
    Object.assign(cache._cacheTTL, ORIGINAL_TTL);
    localStorage.removeItem('plexichat_api_cache');
}

test('the published cap equals the longest legitimate TTL (version)', () => {
    assert.equal(cache.MAX_TTL_MS, 600000);
    assert.equal(cache._getCacheTTL('/version'), 600000,
        'the longest legitimate endpoint must still get its full TTL');
});

test('configureCacheTTL ignores a finite but out-of-range TTL', () => {
    reset();
    const huge = 1000 * 60 * 60 * 24 * 365; // one year in ms
    cache.configureCacheTTL({
        '/users/@me': huge,
        '/users/@me/settings': huge,
        '/evil': huge,
    });

    for (const endpoint of ['/users/@me', '/users/@me/settings', '/evil']) {
        const ttl = cache._getCacheTTL(endpoint);
        assert.ok(Number.isFinite(ttl) && ttl > 0 && ttl <= cache.MAX_TTL_MS,
            `${endpoint} resolved to a poisoned TTL of ${ttl}`);
    }
    assert.equal(cache._getCacheTTL('/users/@me'), DEFAULT_TTL,
        'an auth-sensitive endpoint must keep its short default TTL');
    assert.equal(cache._getCacheTTL('/evil'), DEFAULT_TTL);
    reset();
});

test('a huge TTL passed straight to _setCache yields a bounded expiry', () => {
    reset();
    cache._setCache('GET:/users/@me', { theme: 'stolen' }, 1e12);
    cache.cancelScheduledPersistentSave();

    const entry = cache._cache.get('GET:/users/@me');
    assert.ok(entry, 'the entry should still be stored with a safe default TTL');
    assert.ok(Number.isFinite(entry.expires), `expiry is ${entry.expires}`);
    assert.ok(entry.expires > Date.now(), 'expiry is in the future');
    assert.ok(entry.expires <= Date.now() + cache.MAX_TTL_MS + 5000,
        `expiry ${entry.expires} exceeds the TTL cap`);
    reset();
});

test('a poisoned snapshot cannot restore a body beyond the TTL cap', () => {
    reset();
    const expires = Date.now() + 1e12;
    localStorage.setItem('plexichat_api_cache', JSON.stringify({
        version: cache.cacheVersion,
        timestamp: Date.now(),
        data: {
            'GET:/users/@me/settings': { data: { theme: 'old' }, expires },
        },
    }));

    cache._loadPersistentCache();
    const entry = cache._cache.get('GET:/users/@me/settings');
    assert.ok(entry, 'the snapshot entry should be restored');
    assert.ok(entry.expires <= Date.now() + cache.MAX_TTL_MS + 5000,
        `restored expiry ${entry.expires} exceeds the TTL cap`);
    reset();
});
