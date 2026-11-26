// Regression: cache TTL configuration and lookup must not be reachable via the
// prototype chain. `Object.assign(_cacheTTL, config)` used to feed a JSON-parsed
// own `__proto__` key to the setter, reparenting the config object, and
// `_cacheTTL[endpoint]` walked the prototype chain for keys such as
// "constructor". A malformed TTL from either path also produced a non-numeric
// expiry via `Date.now() + ttl`.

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

test('a JSON-parsed __proto__ config entry cannot reparent the TTL table', () => {
    reset();
    const poisoned = JSON.parse('{"__proto__":{"pollutedEndpoint":999999999},"constructor":999999999}');
    cache.configureCacheTTL(poisoned);

    assert.equal(Object.getPrototypeOf(cache._cacheTTL), Object.prototype,
        'the TTL table prototype must stay Object.prototype');
    assert.equal({}.pollutedEndpoint, undefined, 'global Object.prototype is untouched');
    assert.equal(cache._getCacheTTL('/pollutedEndpoint'), DEFAULT_TTL,
        'an inherited poisoned value must not become an endpoint TTL');
    assert.equal(cache._getCacheTTL('pollutedEndpoint'), DEFAULT_TTL);
    reset();
});

test('prototype-chain keys are not treated as TTLs', () => {
    reset();
    for (const key of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
        const ttl = cache._getCacheTTL(key);
        assert.equal(typeof ttl, 'number', `${key} resolved to ${typeof ttl}`);
        assert.ok(Number.isFinite(ttl) && ttl > 0, `${key} resolved to ${ttl}`);
    }
    reset();
});

test('non-numeric TTLs fall back to a real finite expiry', () => {
    reset();
    cache.configureCacheTTL({ '/future': 'not-a-number', '/forever': Infinity });
    assert.equal(cache._getCacheTTL('/future'), DEFAULT_TTL, 'invalid config value ignored');
    assert.equal(cache._getCacheTTL('/forever'), DEFAULT_TTL, 'Infinity ignored');

    cache._setCache('GET:/direct', { ok: true }, NaN);
    cache.cancelScheduledPersistentSave();
    const entry = cache._cache.get('GET:/direct');
    assert.ok(entry, 'entry was still stored');
    assert.ok(Number.isFinite(entry.expires), `expiry is ${entry.expires}`);
    assert.ok(entry.expires > Date.now(), 'entry uses a positive TTL');
    assert.ok(entry.expires <= Date.now() + DEFAULT_TTL + 5000, 'expiry is bounded');
    reset();
});
