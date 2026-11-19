// Regression suite for in-flight GET coalescing across invalidation.
//
// The dedup map is deliberately cleared on mutations, logout and credential
// changes (see api/request-dedup.js and api/core.js). Two edge cases used to
// undo that hardening:
//
//   1. A GET that was still on the wire when a mutation cleared the map ran an
//      unconditional `delete(dedupKey)` in its finally. If a newer GET had
//      registered the same key in the meantime, that delete evicted the NEW
//      entry, so the next parallel mount issued a duplicate fetch.
//   2. The response cache is shared across users (its key is `GET:${endpoint}`)
//      and init() clears it on a user switch. A response from the PREVIOUS user
//      landing after the new user's first request repopulated that shared cache
//      (and the shared ETag map) with the old user's body, handing it to the new
//      user on the next GET.
//
// Both are pinned below alongside the behaviour that must be preserved: the
// original caller still receives its own response and per-user isolation holds.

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

const BASE = 'http://localhost/api/v1';

function ok(body, etag = null) {
    return {
        status: 200,
        headers: { get: (name) => (name === 'ETag' || name === 'etag' ? etag : null) },
        json: async () => body,
    };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

// GET responses are cached even when `useCache` is false, so clear the cache
// before each synthetic request to keep these assertions about dedup only.
function uncachedGet(endpoint) {
    core._cache.clear();
    return core.request('GET', endpoint, null, false);
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    core.cancelScheduledPersistentSave();
});

afterEach(() => {
    core.cancelScheduledPersistentSave();
    core.clearSessionState();
});

test('a GET settling after a mutation does not evict a newer dedup entry', async () => {
    await core.init(BASE, 'token-a');
    const oldGate = deferred();
    const newGate = deferred();
    let getCalls = 0;
    globalThis.fetch = async (_url, options) => {
        if (options.method === 'POST') return ok({ ok: true });
        getCalls += 1;
        return getCalls === 1 ? oldGate.promise : newGate.promise;
    };

    const stale = uncachedGet('/servers'); // registers K under the old generation
    await core.request('POST', '/servers', { name: 'fresh' }); // clears dedup
    const fresh = uncachedGet('/servers'); // registers a NEW promise under K
    const freshPeer = uncachedGet('/servers'); // must coalesce onto the new one

    assert.equal(getCalls, 2, 'the parallel mount coalesced after invalidation');
    assert.equal(core._pendingRequests.size, 1, 'the newer entry is the only one tracked');

    oldGate.resolve(ok({ version: 1 }));
    assert.deepEqual(await stale, { version: 1 }, 'the original caller still gets its own response');
    assert.equal(core._pendingRequests.size, 1, 'the stale settle must not evict the newer entry');

    const afterStale = uncachedGet('/servers');
    assert.equal(getCalls, 2, 'a GET after the stale settle still coalesces (no duplicate fetch)');

    newGate.resolve(ok({ version: 2 }));
    const results = await Promise.all([fresh, freshPeer, afterStale]);
    for (const result of results) {
        assert.deepEqual(result, { version: 2 }, 'all coalesced callers get the fresh response');
    }
    assert.equal(getCalls, 2, 'no extra network request was issued');
    assert.equal(core._pendingRequests.size, 0, 'settled entries are cleaned up');
});

test('a late response from a previous user is never cached for the new user', async () => {
    await core.init(BASE, 'user-a');
    const aGate = deferred();
    const bGate = deferred();
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
        calls += 1;
        const user = options.headers.Authorization.includes('user-a') ? 'a' : 'b';
        return calls === 1 ? aGate.promise : bGate.promise;
    };

    const fromA = core.request('GET', '/users/@me'); // user A, still on the wire
    await core.init(BASE, 'user-b'); // account switch: clears cache + dedup
    const fromB = core.request('GET', '/users/@me'); // user B

    bGate.resolve(ok({ user: 'b' }));
    assert.deepEqual(await fromB, { user: 'b' });

    // A settles AFTER B's request started and cached its body. Without a
    // scope check at write time this overwrites the shared cache key.
    aGate.resolve(ok({ user: 'a' }));
    assert.deepEqual(await fromA, { user: 'a' }, 'A keeps its own response');

    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'b' });
    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'b' });
    assert.equal(calls, 2, 'B\'s cached body is served; A\'s late body was never cached');
});

test('a late response from a previous user cannot leave its ETag for the new user', async () => {
    await core.init(BASE, 'user-a');
    const aGate = deferred();
    let calls = 0;
    let conditionalHeader = null;
    globalThis.fetch = async (_url, options) => {
        conditionalHeader = options.headers['If-None-Match'] ?? null;
        calls += 1;
        if (calls === 1) return aGate.promise; // user A, held with its own ETag
        if (calls === 2) return ok({ user: 'b' }, 'etag-user-b');
        return ok({ user: 'b' }, 'etag-user-b');
    };

    const fromA = core.request('GET', '/users/@me');
    await core.init(BASE, 'user-b');
    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'b' });

    // A's response carries a different ETag and lands after B's request. It
    // must not replace the ETag remembered for B under the shared cache key.
    aGate.resolve(ok({ user: 'a' }, 'etag-user-a'));
    await fromA;

    // Expire only the cached body in place (keeping the stale body and B's
    // ETag) so the next GET has to send a conditional request and we can
    // observe which ETag it carries.
    const cached = core._cache.get('GET:/users/@me');
    assert.ok(cached, 'B\'s response was cached');
    cached.expires = Date.now() - 1;
    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'b' });
    assert.equal(conditionalHeader, 'etag-user-b', 'B revalidates with its own ETag, not A\'s');
});
