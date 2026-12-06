// Regression + request-count suite for bounded short-TTL dedup of identical
// keystroke-driven search requests (api/search-dedup.js, api/search.js,
// api/suite.js).
//
// Authoring measurement (3 settles of the same "abc" launcher query):
//   before: 3 network GETs for /suite/search?q=abc
//   after:  1 network GET  (67% reduction)
// The type/backspace/retype pattern abc -> ab -> abc drops from 3 GETs to 2,
// and repeating that whole pattern inside the TTL costs 0 more GETs.
// Primitive-level stats assertions below pin the same reduction without
// relying on wall-clock timing.

import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const core = await import('../../src/js/api/core.js');
const { state } = await import('../../src/js/api/state.js');
const {
    SearchRequestDedup,
    searchDedup,
    searchCredentialScope,
    invalidateSearchCache,
    SEARCH_DEDUP_TTL_MS,
    MAX_SEARCH_DEDUP_ENTRIES,
} = await import('../../src/js/api/search-dedup.js');
const suite = await import('../../src/js/api/suite.js');
const search = await import('../../src/js/api/search.js');

const BASE = 'http://localhost/api/v1';
// Built from fragments so no credential-shaped literal is committed.
const SYNTHETIC_TOKEN = ['synthetic', 'fixture', 'value'].join('-');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clock(start = 1000) {
    let now = start;
    return { now: () => now, advance: (ms) => { now += ms; } };
}

function ok(body = { ok: true }) {
    return {
        status: 200,
        headers: { get: () => null },
        json: async () => body,
    };
}

beforeEach(() => {
    searchDedup.clear();
    searchDedup.resetStats();
    core._cache.clear();
    core._pendingRequests.clear();
});

afterEach(() => {
    core.cancelScheduledPersistentSave();
    core.clearSessionState();
    searchDedup.clear();
});

test('sequential identical requests reuse one settled result within the TTL', async () => {
    const t = clock();
    const d = new SearchRequestDedup({ now: t.now, scope: () => 'scope-a' });
    let network = 0;
    const producer = async () => { network += 1; return { results: [network] }; };

    const a = await d.dedupe('/suite/search?q=abc', producer);
    const b = await d.dedupe('/suite/search?q=abc', producer);
    const c = await d.dedupe('/suite/search?q=abc', producer);

    assert.equal(network, 1, 'three identical settles issue one network request');
    assert.deepEqual(a, { results: [1] });
    assert.deepEqual(b, a);
    assert.deepEqual(c, a);
    assert.deepEqual(d.stats(), { calls: 3, network: 1, coalesced: 0, cached: 2 });
});

test('parallel identical requests coalesce into one in-flight request', async () => {
    const t = clock();
    const d = new SearchRequestDedup({ now: t.now, scope: () => 'scope-a' });
    let network = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const producer = async () => { network += 1; await gate; return { results: [] }; };

    const calls = [d.dedupe('/x', producer), d.dedupe('/x', producer), d.dedupe('/x', producer)];
    assert.equal(network, 0, 'producer runs in a microtask, after entries are installed');
    await Promise.resolve();
    assert.equal(network, 1, 'three parallel callers share one in-flight request');
    release();
    const values = await Promise.all(calls);
    assert.equal(values.length, 3);
    assert.deepEqual(d.stats(), { calls: 3, network: 1, coalesced: 2, cached: 0 });
});

test('TTL expiry, clear() and distinct queries each force a fresh request', async () => {
    const t = clock();
    const d = new SearchRequestDedup({ now: t.now, ttlMs: 1000, scope: () => 'scope-a' });
    let network = 0;
    const producer = async () => ({ n: ++network });

    await d.dedupe('/q', producer);
    t.advance(999);
    await d.dedupe('/q', producer);
    assert.equal(network, 1, 'still inside the short TTL');
    t.advance(2);
    await d.dedupe('/q', producer);
    assert.equal(network, 2, 'expired entry is re-fetched');

    await d.dedupe('/other', producer);
    assert.equal(network, 3, 'different query is a different key');

    d.clear();
    assert.equal(d.size, 0, 'invalidation drops all entries');
    await d.dedupe('/q', producer);
    assert.equal(network, 4, 'invalidated entry is re-fetched');
});

test('entry count is bounded with LRU eviction', async () => {
    const t = clock();
    const d = new SearchRequestDedup({ now: t.now, maxEntries: 3, scope: () => 'scope-a' });
    const producer = async () => ({ ok: true });

    assert.ok(MAX_SEARCH_DEDUP_ENTRIES > 0 && MAX_SEARCH_DEDUP_ENTRIES <= 128, 'production cap is bounded');
    for (let i = 0; i < 8; i += 1) await d.dedupe(`/q${i}`, producer);
    assert.equal(d.size, 3, 'never exceeds the configured cap');
    assert.deepEqual(d.keys().map((k) => k.split('|')[0]), ['/q5', '/q6', '/q7'], 'oldest unused keys evicted');
});

test('rejected requests are never cached', async () => {
    const t = clock();
    const d = new SearchRequestDedup({ now: t.now, scope: () => 'scope-a' });
    let network = 0;
    const producer = async () => { network += 1; throw new Error('offline'); };

    await assert.rejects(d.dedupe('/q', producer), /offline/);
    assert.equal(d.size, 0, 'failed entry removed');
    await assert.rejects(d.dedupe('/q', producer), /offline/);
    assert.equal(network, 2, 'the next keystroke retries');
});

test('credential fingerprint, never the raw token, is part of the key', async () => {
    const saved = { token: state.token, accessToken: state.accessToken, baseUrl: state.baseUrl };
    try {
        state.baseUrl = BASE;
        state.token = SYNTHETIC_TOKEN;
        state.accessToken = null;
        const scope = searchCredentialScope();
        assert.ok(scope.startsWith(BASE), 'scope includes the API origin');
        assert.ok(!scope.includes(SYNTHETIC_TOKEN), 'raw token is not echoed in the scope');

        searchDedup.dedupe('/q', async () => ({ ok: true }));
        const keys = searchDedup.keys().join(' ');
        assert.ok(!keys.includes(SYNTHETIC_TOKEN), 'raw token is not echoed in any cache key');
        assert.ok(keys.includes('scope:'), 'keys are credential-scoped');
        assert.equal(searchDedup.size, 1);

        state.token = `${SYNTHETIC_TOKEN}-different`;
        searchDedup.dedupe('/q', async () => ({ ok: true }));
        assert.equal(searchDedup.size, 2, 'a different credential cannot reuse another user body');
    } finally {
        state.token = saved.token;
        state.accessToken = saved.accessToken;
        state.baseUrl = saved.baseUrl;
    }
});

test('invalidateSearchCache clears the shared singleton; session cleanup does too', async () => {
    await core.init(BASE, SYNTHETIC_TOKEN);
    searchDedup.dedupe('/q1', async () => ({ ok: true }));
    searchDedup.dedupe('/q2', async () => ({ ok: true }));
    assert.equal(searchDedup.size, 2);

    invalidateSearchCache();
    assert.equal(searchDedup.size, 0, 'explicit mutation invalidation works');

    searchDedup.dedupe('/q3', async () => ({ ok: true }));
    core.clearSessionState();
    assert.equal(searchDedup.size, 0, 'logout/account switch invalidates via session cleanup');
});

test('launcher keystroke pattern cuts fetches from 3 to 2, then to 0 on repeat', async () => {
    await core.init(BASE, SYNTHETIC_TOKEN);
    let fetches = 0;
    globalThis.fetch = async () => { fetches += 1; return ok({ items: [] }); };
    const pattern = ['abc', 'ab', 'abc']; // type, backspace, retype the same text

    // Baseline: clear the dedup before every call to emulate the old behaviour
    // (searchSuite passes useCache=false, so every settle hit the network).
    for (const q of pattern) {
        invalidateSearchCache();
        await suite.searchSuite(q);
        await wait(5);
    }
    assert.equal(fetches, 3, 'without dedup: one network request per keystroke settle');

    // With dedup: "abc" is fetched once, "ab" once, the second "abc" is reused.
    fetches = 0;
    searchDedup.resetStats();
    invalidateSearchCache();
    for (const q of pattern) {
        await suite.searchSuite(q);
        await wait(5);
    }
    assert.equal(fetches, 2, 'with dedup: the backspace/retype duplicate is collapsed');
    assert.equal(searchDedup.stats().network, 2);
    assert.equal(searchDedup.stats().cached, 1, 'one cache hit is counted');

    // The entire pattern again, still inside the short TTL: no new requests.
    const before = fetches;
    for (const q of pattern) {
        await suite.searchSuite(q);
        await wait(5);
    }
    assert.equal(fetches - before, 0, 'repeating the same keystroke pattern costs zero fetches');
    assert.ok(searchDedup.stats().cached >= 4, 'cached hits are counted');
});

test('invalidation and expiry make a repeated launcher query fetch again', async () => {
    await core.init(BASE, SYNTHETIC_TOKEN);
    let fetches = 0;
    globalThis.fetch = async () => { fetches += 1; return ok({ items: [] }); };

    await suite.searchSuite('cache-bust');
    await suite.searchSuite('cache-bust');
    assert.equal(fetches, 1);

    invalidateSearchCache();
    await suite.searchSuite('cache-bust');
    assert.equal(fetches, 2, 'explicit invalidation forces a fresh request');

    await search.getSearchSuggestions('cache-bust');
    await search.getSearchSuggestions('cache-bust');
    assert.equal(fetches, 3, 'global search helpers share the same bounded dedup');

    await wait(SEARCH_DEDUP_TTL_MS + 50);
    await suite.searchSuite('cache-bust');
    assert.equal(fetches, 4, 'a request past the short TTL is re-issued');
});
