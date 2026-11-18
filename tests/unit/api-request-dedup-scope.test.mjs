// Regression suite for bounded, user-scoped request coalescing in api/core.js.
//
// Parallel component mounts used to fire the same GET several times before any
// response landed. The old dedup key was `${method}:${endpoint}` in an
// unbounded Map: it ignored the API origin and the signed-in credential and
// lived until the promise settled (forever for a hung fetch). Switching users
// without a logout could therefore hand one user's in-flight response (or a
// cached body) to another user on the same path.
//
// The dedup now lives in ./request-dedup.js, keyed by the full credentialed
// URL plus a credential fingerprint, bounded, short-TTL, and cleared on
// mutation/logout. All three properties are pinned below.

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
const {
    BoundedRequestDedup,
    createDedupKey,
    credentialFingerprint,
    MAX_INFLIGHT_REQUESTS,
    INFLIGHT_TTL_MS,
} = await import('../../src/js/api/request-dedup.js');

const BASE = 'http://localhost/api/v1';

function ok(body) {
    return {
        status: 200,
        headers: { get: () => null },
        json: async () => body,
    };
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

test('parallel identical credentialed GETs coalesce into one fetch', async () => {
    await core.init(BASE, 'token-a');

    let release;
    let calls = 0;
    globalThis.fetch = async (url, options) => {
        calls += 1;
        assert.equal(options.headers.Authorization, 'Bearer token-a');
        assert.match(url, /\/users\/@me$/);
        return new Promise((resolve) => {
            release = () => resolve(ok({ user: 'a' }));
        });
    };

    const first = core.request('GET', '/users/@me');
    const second = core.request('GET', '/users/@me');

    assert.equal(calls, 1, 'two parallel mounts only hit the network once');
    assert.equal(core._pendingRequests.size, 1);
    const key = [...core._pendingRequests.keys()][0];
    assert.ok(key.includes(BASE), 'dedup key carries the full credentialed URL');
    assert.ok(key.includes('user:'), 'dedup key is credential-scoped');

    release();
    const [a, b] = await Promise.all([first, second]);
    assert.deepEqual(a, { user: 'a' });
    assert.deepEqual(b, a);
    assert.equal(core._pendingRequests.size, 0, 'entry is removed once settled');
});

test('in-flight GETs from two different users are never coalesced', async () => {
    await core.init(BASE, 'user-a');
    const resolvers = [];
    globalThis.fetch = async (_url, options) => {
        const user = options.headers.Authorization.includes('user-a') ? 'a' : 'b';
        return new Promise((resolve) => {
            resolvers.push(() => resolve(ok({ user })));
        });
    };

    const fromA = core.request('GET', '/users/@me');
    // Account switch without an explicit logout in between.
    await core.init(BASE, 'user-b');
    const fromB = core.request('GET', '/users/@me');

    assert.equal(resolvers.length, 2, 'each credential gets its own request');
    resolvers.forEach((resolve) => resolve());

    const [a, b] = await Promise.all([fromA, fromB]);
    assert.deepEqual(a, { user: 'a' }, 'user A keeps its own response');
    assert.deepEqual(b, { user: 'b' }, 'user B never sees user A\'s response');
});

test('a cached body is not reused after the signed-in credential changes', async () => {
    await core.init(BASE, 'user-a');
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
        calls += 1;
        const user = options.headers.Authorization.includes('user-a') ? 'a' : 'b';
        return ok({ user });
    };

    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'a' });
    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'a' });
    assert.equal(calls, 1, 'same user reuses the cached body');

    await core.init(BASE, 'user-b');
    assert.deepEqual(await core.request('GET', '/users/@me'), { user: 'b' });
    assert.equal(calls, 2, 'the new user refetches instead of reusing user A data');
});

test('a successful mutation invalidates cached responses and dedup state', async () => {
    await core.init(BASE, 'token-a');
    let version = 1;
    let getCalls = 0;
    globalThis.fetch = async (_url, options) => {
        if (options.method === 'POST') return ok({ ok: true });
        getCalls += 1;
        return ok({ version });
    };

    assert.deepEqual(await core.request('GET', '/servers'), { version: 1 });
    assert.deepEqual(await core.request('GET', '/servers'), { version: 1 });
    assert.equal(getCalls, 1, 'unchanged GET is served from cache');

    version = 2;
    await core.request('POST', '/servers', { name: 'fresh' });

    assert.deepEqual(await core.request('GET', '/servers'), { version: 2 });
    assert.equal(getCalls, 2, 'the mutation invalidated the stale body');
    assert.equal(core._pendingRequests.size, 0, 'no in-flight entry survived the mutation');
});

test('a GET settling after a mutation cannot repopulate the cache with a stale body', async () => {
    await core.init(BASE, 'token-a');
    let releaseGet;
    let getCalls = 0;
    globalThis.fetch = async (_url, options) => {
        if (options.method === 'POST') return ok({ ok: true });
        getCalls += 1;
        if (getCalls === 1) {
            return new Promise((resolve) => {
                releaseGet = () => resolve(ok({ version: 1 }));
            });
        }
        return ok({ version: 2 });
    };

    const slowGet = core.request('GET', '/servers');
    assert.equal(core._pendingRequests.size, 1);

    await core.request('POST', '/servers', { name: 'fresh' });
    assert.equal(core._pendingRequests.size, 0, 'the mutation dropped the in-flight dedup entry');

    const afterWrite = core.request('GET', '/servers');
    assert.equal(getCalls, 2, 'the post-write GET must start its own fetch');
    releaseGet();

    assert.deepEqual(await slowGet, { version: 1 }, 'the original caller still gets its own response');
    assert.deepEqual(await afterWrite, { version: 2 });
    assert.deepEqual(await core.request('GET', '/servers'), { version: 2 });
    assert.equal(getCalls, 2, 'the slow GET never cached its pre-write body');
});

test('logout clears in-flight dedup entries', async () => {
    await core.init(BASE, 'token-a');
    let release;
    globalThis.fetch = async () => new Promise((resolve) => {
        release = () => resolve(ok({ ok: true }));
    });

    const pending = core.request('GET', '/users/@me');
    assert.equal(core._pendingRequests.size, 1);

    core.clearSessionState();
    assert.equal(core._pendingRequests.size, 0, 'logout drops all in-flight entries');

    release();
    await pending;
});

test('dedup keys differ by credential and by origin', () => {
    const url = `${BASE}/users/@me`;
    const a = createDedupKey('GET', url, `scope:${credentialFingerprint('user-a')}`);
    const b = createDedupKey('GET', url, `scope:${credentialFingerprint('user-b')}`);
    const otherOrigin = createDedupKey('GET', 'http://other/api/v1/users/@me', `scope:${credentialFingerprint('user-a')}`);

    assert.notEqual(a, b, 'different credentials must not collide');
    assert.notEqual(a, otherOrigin, 'different origins must not collide');
    assert.equal(a, createDedupKey('GET', url, `scope:${credentialFingerprint('user-a')}`));
});

test('the dedup store is bounded and ignores stale in-flight entries', () => {
    const dedup = new BoundedRequestDedup({ maxEntries: 3, ttlMs: 10 });
    const never = new Promise(() => {});
    const now = 1000;
    for (let i = 0; i < MAX_INFLIGHT_REQUESTS; i += 1) {
        dedup.set(`key-${i}`, never, now);
    }
    assert.ok(dedup.size <= 3, `store grew to ${dedup.size} entries despite the cap`);
    assert.equal(dedup.get('key-0', now), null, 'over-cap entry was evicted');
    assert.equal(dedup.get(keyOfLast(dedup), now), never, 'fresh entry is returned');
    assert.equal(dedup.get(keyOfLast(dedup), now + INFLIGHT_TTL_MS + 1), null, 'stale entry is ignored');
    assert.equal(dedup.size, 2, 'only the stale entry was dropped');
});

function keyOfLast(dedup) {
    return [...dedup.keys()].at(-1);
}
