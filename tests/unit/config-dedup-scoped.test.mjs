// Credential-scoped config load dedup: bounded, short-TTL, fail-closed.
//
// Before: a config GET that opts out of the API response cache (e.g.
// GET /capabilities/artifacts with useCache=false) was reissued on every pane
// open/refresh — N sequential calls meant N network round trips. After:
// concurrent callers share one in-flight load and a validated response is
// reused for a short TTL. No credential is stored in a key, a different user or
// server cannot hit another entry, and only error-free responses are memoized.

import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialFingerprint } from '../../src/js/api/request-dedup.js';
import {
    fetchScopedConfig,
    configCacheKey,
    clearConfigCache,
    resetConfigStats,
    configStats,
    CONFIG_CACHE_TTL_MS,
    CONFIG_CACHE_CAP,
} from '../../src/js/api/config-dedup.js';

const CAPS = { artifacts: { state: 'available' }, artifacts_whiteboard: { state: 'available' } };

function countingLoad(payload = CAPS) {
    const state = { calls: 0 };
    state.fn = async () => {
        state.calls += 1;
        return payload;
    };
    return state;
}

function fresh(clock = 1000) {
    clearConfigCache();
    resetConfigStats();
    const state = { clock };
    state.now = () => state.clock;
    return state;
}

test('before/after: N sequential config loads collapse to one inside the TTL', async () => {
    // "Before" model: every replay calls the loader directly (useCache=false).
    const before = countingLoad();
    for (let i = 0; i < 8; i += 1) await before.fn();
    assert.equal(before.calls, 8, 'old path: one authenticated config GET per replay');

    // "After": the same burst through the dedup layer.
    const { now } = fresh();
    const after = countingLoad();
    const scope = configCacheKey('https://chat.example/api/v1', 'fingerprint-A');
    const results = [];
    for (let i = 0; i < 8; i += 1) {
        results.push(await fetchScopedConfig({ scope, load: after.fn, now }));
    }
    assert.equal(after.calls, 1, 'sequential replay shares one real load');
    assert.equal(configStats.fetches, 1);
    assert.ok(configStats.hits >= 7, 'warm hits are recorded');
    assert.ok(results.every((r) => r === CAPS), 'every caller gets the validated config');
    assert.ok(after.calls < before.calls, 'measurable reduction in real config loads');
});

test('concurrent callers share a single in-flight load', async () => {
    const { now } = fresh();
    const loader = countingLoad();
    const scope = configCacheKey('https://chat.example/api/v1', 'fingerprint-A');
    const settled = await Promise.all(
        Array.from({ length: 10 }, () => fetchScopedConfig({ scope, load: loader.fn, now })),
    );
    assert.equal(loader.calls, 1, 'one winner for the whole burst');
    assert.ok(settled.every((r) => r === settled[0]), 'all callers receive the same result');
});

test('validated result is reused within TTL and refetched after it', async () => {
    const state = fresh();
    const loader = countingLoad();
    const opts = {
        scope: configCacheKey('https://chat.example/api/v1', 'fingerprint-A'),
        load: loader.fn,
        now: state.now,
    };
    await fetchScopedConfig(opts);
    state.clock += CONFIG_CACHE_TTL_MS - 1;
    await fetchScopedConfig(opts);
    assert.equal(loader.calls, 1, 'no fetch inside the TTL');

    state.clock += 2; // cross the TTL boundary
    await fetchScopedConfig(opts);
    assert.equal(loader.calls, 2, 'expired entry is refetched');
});

test('credential and server are isolated: no cross-user entry reuse', async () => {
    const { now } = fresh();
    const loader = countingLoad();
    const base = 'https://chat.example/api/v1';
    await fetchScopedConfig({ scope: configCacheKey(base, 'user-A'), load: loader.fn, now });
    await fetchScopedConfig({ scope: configCacheKey(base, 'user-B'), load: loader.fn, now });
    await fetchScopedConfig({ scope: configCacheKey('https://other.example/api/v1', 'user-A'), load: loader.fn, now });
    assert.equal(loader.calls, 3, 'different user or server never shares a cached config');

    // Callers must pass a one-way fingerprint, never the raw credential.
    const fingerprint = credentialFingerprint('super-secret-token-A');
    const key = configCacheKey(base, fingerprint);
    assert.equal(key.includes('super-secret-token-A'), false, 'raw token is not stored in the key');
    assert.ok(key.includes(fingerprint), 'only the fingerprint enters the key');
});

test('memo is a bounded LRU, never unbounded', async () => {
    const { now } = fresh();
    const loader = countingLoad();
    const opts = (u) => ({
        scope: configCacheKey('https://chat.example/api/v1', u),
        load: loader.fn,
        now,
    });
    for (let i = 0; i < CONFIG_CACHE_CAP + 3; i += 1) await fetchScopedConfig(opts('user-' + i));
    assert.equal(loader.calls, CONFIG_CACHE_CAP + 3);

    // The oldest scope was evicted, so it must load again.
    await fetchScopedConfig(opts('user-0'));
    assert.equal(loader.calls, CONFIG_CACHE_CAP + 4, 'evicted entry is recomputed, never unbounded');
});

test('fail-closed: errors and rejections are never cached, gates still see them', async () => {
    const { now } = fresh();
    const scope = configCacheKey('https://chat.example/api/v1', 'user-A');

    const errorResult = { error: { code: 403, message: 'forbidden' } };
    const denied = countingLoad(errorResult);
    const first = await fetchScopedConfig({ scope, load: denied.fn, now });
    const second = await fetchScopedConfig({ scope, load: denied.fn, now });
    assert.equal(first, errorResult, 'error result reaches the caller');
    assert.equal(second, errorResult, 'error result reaches the caller again');
    assert.equal(denied.calls, 2, 'an error response is not memoized');

    const rejected = { calls: 0, fn: async () => { rejected.calls += 1; throw new Error('offline'); } };
    await assert.rejects(
        () => fetchScopedConfig({ scope: 'network-down', load: rejected.fn, now }),
        /offline/,
    );
    await assert.rejects(
        () => fetchScopedConfig({ scope: 'network-down', load: rejected.fn, now }),
        /offline/,
    );
    assert.equal(rejected.calls, 2, 'rejection is not memoized and still reaches the caller');
});

test('clear/reset seams drop cached state and counters', async () => {
    fresh();
    const loader = countingLoad();
    const opts = { scope: configCacheKey('https://chat.example/api/v1', 'user-A'), load: loader.fn };
    await fetchScopedConfig(opts);
    assert.equal(configStats.fetches, 1);
    clearConfigCache();
    resetConfigStats();
    assert.equal(configStats.fetches, 0);
    await fetchScopedConfig(opts);
    assert.equal(loader.calls, 2, 'cleared cache forces a fresh load');
});
