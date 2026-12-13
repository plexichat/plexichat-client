// Clone-count regression for warm GET reuse in api/core.js.
//
// request() captures the stale body an ETag revalidation (304) could answer
// from BEFORE the fresh-cache lookup, because that lookup drops an expired
// entry. The capture used to clone the cached top-level container eagerly, so
// every warm GET carrying an ETag paid TWO shallow clones: one for the peek
// that was usually discarded, one for the actual cache hit. The peek is now
// raw (cached snapshots are immutable) and the 304 branch clones lazily.
//
// Measured with getCloneStats().shallow on the shared harness:
//   before -> 2 shallow clones per warm GET
//   after  -> 1 shallow clone per warm GET
// The 304 path is pinned as well: dropping the eager clone must not lose the
// stale body when the entry has expired by the time the conditional response
// arrives.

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
const cache = await import('../../src/js/api/cache.js');

const BASE = 'http://localhost/api/v1';
const ENDPOINT = '/users/@me';
const CACHE_KEY = `GET:${ENDPOINT}`;
const BODY = { rows: Array.from({ length: 64 }, (_, i) => ({ id: i })) };

function jsonResponse(body, { status = 200, etag = null } = {}) {
    return {
        status,
        headers: { get: (name) => (name === 'ETag' || name === 'etag' ? etag : null) },
        json: async () => body,
    };
}

const realFetch = globalThis.fetch;

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    core.cancelScheduledPersistentSave();
});

afterEach(() => {
    core.cancelScheduledPersistentSave();
    core.clearSessionState();
    globalThis.fetch = realFetch;
});

test('a warm ETagged GET reuses the cached body with exactly one top-level clone', async () => {
    await core.init(BASE, 'token-a');
    let fetchCalls = 0;
    globalThis.fetch = async () => {
        fetchCalls += 1;
        return jsonResponse(BODY, { etag: 'W/"v1"' });
    };

    const first = await core.request('GET', ENDPOINT);
    const before = cache.getCloneStats().shallow;
    const warm = await core.request('GET', ENDPOINT);
    const clones = cache.getCloneStats().shallow - before;

    assert.equal(fetchCalls, 1, 'the warm GET was served from the response cache');
    assert.equal(clones, 1, 'one clone per warm hit (before: 2 - the eager revalidation peek)');
    assert.deepEqual(warm, first, 'the warm caller still gets the cached body');
    assert.notEqual(warm, first, 'each read gets its own top-level container');
    assert.equal(warm.rows, first.rows, 'nested records are shared, not copied');
    assert.notEqual(warm, core._cache.get(CACHE_KEY).data, 'the raw cache slot was not handed out');
});

test('a 304 still revalidates from the stale body after the fresh lookup dropped it', async () => {
    await core.init(BASE, 'token-a');
    let mode = 'fresh';
    let conditionalHeader = null;
    globalThis.fetch = async (_url, options) => {
        if (mode === 'fresh') return jsonResponse(BODY, { etag: 'W/"v1"' });
        conditionalHeader = options.headers['If-None-Match'] ?? null;
        return { status: 304, headers: { get: () => null }, json: async () => { throw new Error('304 has no body'); } };
    };

    await core.request('GET', ENDPOINT);
    // Expire the entry but keep its ETag: the next request's fresh-cache
    // lookup deletes it before the conditional response arrives.
    core._cache.get(CACHE_KEY).expires = Date.now() - 1;
    mode = '304';

    const revalidated = await core.request('GET', ENDPOINT);

    assert.equal(conditionalHeader, 'W/"v1"', 'the conditional request carried the remembered ETag');
    assert.deepEqual(revalidated, BODY, 'the stale body answered the 304');
    assert.ok(core._cache.get(CACHE_KEY).expires > Date.now(), 'the revalidated entry was refreshed');
});
