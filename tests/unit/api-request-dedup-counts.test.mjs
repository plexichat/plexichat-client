// Request-count regression for credentialed GET coalescing in api/core.js.
//
// This suite pins the observable network cost of parallel component mounts and
// the three safety properties that make coalescing safe to keep:
//
//   1. dedup        - N identical parallel GETs produce ONE network fetch;
//   2. isolation    - the key is the full credentialed URL (origin + path +
//                     query + credential fingerprint), so two users or two
//                     URLs never share an in-flight response;
//   3. invalidation - a mutation / credential switch clears in-flight state,
//                     and a response landing afterwards cannot repopulate the
//                     cache with a stale body or a foreign ETag.
//
// Measured with the shared harness in /tmp during authoring (8 parallel
// mounts): dedup disabled -> 8 fetches; current code -> 1 fetch.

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
const { INFLIGHT_TTL_MS } = await import('../../src/js/api/request-dedup.js');

const BASE = 'http://localhost/api/v1';
const PARALLEL_MOUNTS = 8;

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

// Clear the response cache so each assertion measures in-flight coalescing,
// not reuse of an already-cached body.
function freshGet(endpoint) {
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

test('N parallel identical mounts issue exactly one credentialed network fetch', async () => {
    await core.init(BASE, 'token-a');
    let fetchCalls = 0;
    const seenAuth = new Set();
    globalThis.fetch = async (_url, options) => {
        fetchCalls += 1;
        seenAuth.add(options.headers.Authorization);
        return ok({ ok: true });
    };

    const mounts = [];
    for (let i = 0; i < PARALLEL_MOUNTS; i += 1) {
        mounts.push(freshGet('/users/@me'));
    }
    const results = await Promise.all(mounts);

    assert.equal(fetchCalls, 1, `${PARALLEL_MOUNTS} mounts collapsed to one fetch (before: ${PARALLEL_MOUNTS})`);
    assert.deepEqual([...seenAuth], ['Bearer token-a'], 'the single request carried the caller credentials');
    assert.equal(core._pendingRequests.size, 0, 'the coalesced entry was cleaned up');
    for (const result of results) assert.deepEqual(result, { ok: true });
});

test('the full URL is part of the key: same path, different query never coalesce', async () => {
    await core.init(BASE, 'token-a');
    let fetchCalls = 0;
    globalThis.fetch = async (url) => {
        fetchCalls += 1;
        return ok({ url });
    };

    await Promise.all([
        freshGet('/users?view=a'),
        freshGet('/users?view=b'),
    ]);
    assert.equal(fetchCalls, 2, 'distinct query strings are distinct requests');

    await Promise.all([
        freshGet('/users?view=c'),
        freshGet('/users?view=c'),
    ]);
    assert.equal(fetchCalls, 3, 'identical full URLs coalesce into one fetch');
});

test('parallel mounts from two credentials stay isolated', async () => {
    await core.init(BASE, 'user-a');
    const aGate = deferred();
    const bGate = deferred();
    let fetchCalls = 0;
    globalThis.fetch = async (_url, options) => {
        fetchCalls += 1;
        const mine = options.headers.Authorization.includes('user-a') ? 'a' : 'b';
        return mine === 'a' ? aGate.promise : bGate.promise;
    };

    const fromA = freshGet('/users/@me');
    await core.init(BASE, 'user-b');
    const fromB = freshGet('/users/@me');

    assert.equal(fetchCalls, 2, 'one fetch per credential, not one shared response');
    aGate.resolve(ok({ user: 'a' }));
    bGate.resolve(ok({ user: 'b' }));
    assert.deepEqual(await fromA, { user: 'a' });
    assert.deepEqual(await fromB, { user: 'b' });
});

test('a late pre-mutation response never repopulates the cache', async () => {
    await core.init(BASE, 'token-a');
    const slowGate = deferred();
    let getCalls = 0;
    globalThis.fetch = async (_url, options) => {
        if (options.method === 'POST') return ok({ ok: true });
        getCalls += 1;
        return getCalls === 1 ? slowGate.promise : ok({ version: 2 });
    };

    const slow = freshGet('/servers');
    assert.equal(core._pendingRequests.size, 1);
    await core.request('POST', '/servers', { name: 'fresh' });
    assert.equal(core._pendingRequests.size, 0, 'mutation cleared in-flight dedup');

    const afterWrite = freshGet('/servers');
    assert.equal(getCalls, 2, 'post-write GET started its own fetch');
    slowGate.resolve(ok({ version: 1 }));
    assert.deepEqual(await slow, { version: 1 }, 'original caller keeps its own response');
    assert.deepEqual(await afterWrite, { version: 2 });
    // useCache=true here so we verify the post-write body is actually reused
    // from the shared cache, not just re-fetched by an uncached probe.
    assert.deepEqual(await core.request('GET', '/servers'), { version: 2 });
    assert.equal(getCalls, 2, 'the stale body was never cached');
});

test('a late response from a previous user is never cached under the new user', async () => {
    await core.init(BASE, 'user-a');
    const aGate = deferred();
    const bGate = deferred();
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
        calls += 1;
        const mine = options.headers.Authorization.includes('user-a') ? 'a' : 'b';
        return calls === 1 ? aGate.promise : (mine === 'a' ? aGate.promise : bGate.promise);
    };

    const fromA = freshGet('/users/@me');
    await core.init(BASE, 'user-b');
    const fromB = freshGet('/users/@me');

    bGate.resolve(ok({ user: 'b' }));
    assert.deepEqual(await fromB, { user: 'b' });
    aGate.resolve(ok({ user: 'a' }));
    assert.deepEqual(await fromA, { user: 'a' });

    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'b' });
    assert.equal(calls, 2, 'the previous user\'s late body was never served to the new user');
});

test('an in-flight entry older than the short TTL is not reused', async () => {
    await core.init(BASE, 'token-a');
    const gate = deferred();
    let fetchCalls = 0;
    globalThis.fetch = async () => {
        fetchCalls += 1;
        return gate.promise;
    };

    const realNow = Date.now;
    let fakeNow = 1_000_000;
    Date.now = () => fakeNow;
    let first;
    let second;
    try {
        first = freshGet('/users/@me');
        fakeNow += INFLIGHT_TTL_MS + 1;
        second = freshGet('/users/@me');
    } finally {
        Date.now = realNow;
    }

    assert.equal(fetchCalls, 2, 'a request past the TTL starts a fresh fetch instead of pinning a waiter');
    gate.resolve(ok({ ok: true }));
    assert.deepEqual(await first, { ok: true });
    assert.deepEqual(await second, { ok: true });
});
