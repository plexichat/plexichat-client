// Voice ICE/TURN config fetch: bounded, credential-scoped dedup + short TTL.
//
// Before: every joinChannel (and every periodic refresh) issued its own raw,
// authenticated GET /voice/ice-servers, so a rapid switch/reconnect replay
// minted the same TURN credentials N times. After: concurrent callers share one
// request and a validated config is reused for a short, bounded TTL.
// No token is stored in a key, no unsanitized URL is ever cached, and a rotated
// credential or a different server cannot hit another user's entry.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    fetchIceConfig,
    iceConfigKey,
    clearIceConfigCache,
    resetIceConfigStats,
    iceConfigStats,
    ICE_CONFIG_TTL_MS,
} from '../../src/js/voice/ice-fetch.js';

const VALID = {
    ice_servers: [
        { urls: ['stun:stun.example.org:3478'] },
        { urls: ['turn:turn.example.org:3478'], username: 'u1', credential: 'c1', credentialType: 'password' },
    ],
};

function countingFetch(payload = VALID, { ok = true } = {}) {
    const state = { calls: 0, urls: [], headers: [] };
    state.fn = async (url, headers) => {
        state.calls += 1;
        state.urls.push(url);
        state.headers.push(headers);
        return { ok, json: async () => payload };
    };
    return state;
}

function fresh(clock = 1000) {
    clearIceConfigCache();
    resetIceConfigStats();
    const state = { clock };
    state.now = () => state.clock;
    return state;
}

test('before/after: N raw fetches collapse to one request for a burst', async () => {
    // "Before" model: the old join path called doFetch once per join.
    const before = countingFetch();
    for (let i = 0; i < 8; i += 1) await before.fn('https://chat.example/api/v1/voice/ice-servers', {});
    assert.equal(before.calls, 8, 'old path: one authenticated GET per join');

    // "After": the same burst through the dedup layer.
    const { now } = fresh();
    const after = countingFetch();
    const results = await Promise.all(Array.from({ length: 8 }, () => fetchIceConfig({
        baseUrl: 'https://chat.example/api/v1',
        token: 'token-A',
        doFetch: after.fn,
        now,
    })));
    assert.equal(after.calls, 1, 'burst shares a single in-flight request');
    assert.equal(iceConfigStats.fetches, 1);
    assert.ok(results.every((r) => r === results[0]), 'every caller gets the validated config');
    assert.ok(after.calls < before.calls, 'measurable reduction in real fetches');
});

test('URL shape and auth header are preserved for the real request', async () => {
    const { now } = fresh();
    const f = countingFetch();
    await fetchIceConfig({
        baseUrl: 'https://chat.example/api/v1///',
        token: 'token-A',
        doFetch: f.fn,
        now,
    });
    assert.equal(f.calls, 1);
    assert.equal(f.urls[0], 'https://chat.example/api/v1/voice/ice-servers');
    assert.equal(f.headers[0].Authorization, 'Bearer token-A');
});

test('validated result is reused within the TTL and refetched after it', async () => {
    const state = fresh();
    const f = countingFetch();
    const opts = {
        baseUrl: 'https://chat.example/api/v1',
        token: 'token-A',
        doFetch: f.fn,
        now: state.now,
    };
    await fetchIceConfig(opts);
    state.clock += ICE_CONFIG_TTL_MS - 1;
    await fetchIceConfig(opts);
    assert.equal(f.calls, 1, 'warm hit inside TTL performs no fetch');
    assert.ok(iceConfigStats.hits >= 1);

    state.clock += 2; // cross the TTL boundary
    await fetchIceConfig(opts);
    assert.equal(f.calls, 2, 'expired entry is refetched');
});

test('credential and server are isolated: no cross-user entry reuse', async () => {
    const { now } = fresh();
    const f = countingFetch();
    const base = { baseUrl: 'https://chat.example/api/v1', doFetch: f.fn, now };
    await fetchIceConfig({ ...base, token: 'token-A' });
    await fetchIceConfig({ ...base, token: 'token-B' });
    await fetchIceConfig({ ...base, baseUrl: 'https://other.example/api/v1', token: 'token-A' });
    assert.equal(f.calls, 3, 'different user or server never shares a cached config');

    const key = iceConfigKey('https://chat.example/api/v1', 'super-secret-token-A');
    assert.equal(key.includes('super-secret-token-A'), false, 'raw token is not stored in the key');
});

test('result cache is a bounded LRU', async () => {
    const state = fresh();
    const f = countingFetch();
    const opts = (token) => ({
        baseUrl: 'https://chat.example/api/v1',
        token,
        doFetch: f.fn,
        now: state.now,
    });

    // Fill past the hard cap with distinct credentials at a fixed clock.
    for (let i = 0; i < 6; i += 1) await fetchIceConfig(opts('user-' + i));
    assert.equal(f.calls, 6);

    // The oldest credential was evicted, so it must hit the network again.
    await fetchIceConfig(opts('user-0'));
    assert.equal(f.calls, 7, 'an evicted entry is recomputed, never unbounded');
});

test('failed or rejected requests are never cached', async () => {
    const { now } = fresh();
    const base = { baseUrl: 'https://chat.example/api/v1', token: 'token-A', now };

    const notOk = countingFetch(VALID, { ok: false });
    assert.equal(await fetchIceConfig({ ...base, doFetch: notOk.fn }), null);
    assert.equal(await fetchIceConfig({ ...base, doFetch: notOk.fn }), null);
    assert.equal(notOk.calls, 2, 'a non-ok response is not memoized');

    const rejected = { calls: 0, fn: async () => { rejected.calls += 1; throw new Error('offline'); } };
    await assert.rejects(() => fetchIceConfig({ ...base, token: 'token-C', doFetch: rejected.fn }), /offline/);
    await assert.rejects(() => fetchIceConfig({ ...base, token: 'token-C', doFetch: rejected.fn }), /offline/);
    assert.equal(rejected.calls, 2, 'a rejection is not memoized and still reaches the caller');
});

test('URL/protocol guards still run; only sanitized output is cached', async () => {
    const { now } = fresh();
    const hostile = {
        ice_servers: [
            { urls: ['http://plain.example/turn'] },
            { urls: ['javascript:alert(1)'] },
            { urls: ['stun:stun.example.org:3478'] },
        ],
    };
    const f = countingFetch(hostile);
    const opts = {
        baseUrl: 'https://chat.example/api/v1',
        token: 'token-A',
        doFetch: f.fn,
        now,
    };
    const first = await fetchIceConfig(opts);
    assert.deepEqual(first, [{ urls: 'stun:stun.example.org:3478' }], 'only allow-listed ICE URLs survive');
    const second = await fetchIceConfig(opts);
    assert.equal(f.calls, 1, 'cache hit reuses the already-sanitized result');
    assert.deepEqual(second, first, 'no unsanitized payload can enter the cache');
});

test('clear/reset seams drop cached state and counters', async () => {
    fresh();
    const f = countingFetch();
    const opts = { baseUrl: 'https://chat.example/api/v1', token: 'token-A', doFetch: f.fn };
    await fetchIceConfig(opts);
    assert.equal(iceConfigStats.fetches, 1);
    clearIceConfigCache();
    resetIceConfigStats();
    assert.equal(iceConfigStats.fetches, 0);
    await fetchIceConfig(opts);
    assert.equal(f.calls, 2, 'cleared cache forces a fresh request');
});
