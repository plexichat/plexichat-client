// Concurrent duplicate token-refresh regression.
//
// Before the fix, every caller of PlexiAPI.refreshToken() issued its own
// POST /auth/refresh. With bearer rotation the first response invalidates the
// stale token the later requests still carry, so those callers 401 and may
// sign out a live session. The WebSocket identify() path and 401 retry paths
// can easily call refreshToken() many times in the same tick.
//
// Measured in /tmp while authoring (8 concurrent callers):
//   before: 8 refresh requests
//   after:  1 refresh request (all callers share the rotated token)
//
// The coalescing is keyed by a non-reversible fingerprint of the credential
// (origin + bearer/api token) and has single-winner semantics: exactly one
// caller performs the refresh; a late `finally` never evicts a newer winner.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'http://localhost/app.html' });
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
const { refreshToken, _refreshInFlight } = await import('../../src/js/api/auth.js');
const { SingleWinnerDedup } = await import('../../src/js/api/request-dedup.js');

const BASE = 'http://localhost/api/v1';
const PARALLEL = 8;
const tick = () => new Promise((r) => { setTimeout(r, 0); });

function jsonResponse(status, body) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null },
        json: async () => body,
    };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    core.cancelScheduledPersistentSave();
    _refreshInFlight.clear();
});

afterEach(() => {
    core.cancelScheduledPersistentSave();
    core.clearSessionState();
    _refreshInFlight.clear();
});

test('N concurrent refreshToken() calls issue exactly ONE refresh request', async () => {
    await core.init(BASE, 'stale-token');
    let refreshCalls = 0;
    const gates = [];
    globalThis.fetch = async () => {
        refreshCalls += 1;
        const gate = deferred();
        gates.push(gate);
        return gate.promise;
    };

    const calls = [];
    for (let i = 0; i < PARALLEL; i += 1) calls.push(refreshToken());
    await tick();
    assert.equal(refreshCalls, 1, `${PARALLEL} concurrent callers collapsed to one request (before: ${PARALLEL})`);
    assert.equal(_refreshInFlight.size, 1, 'one in-flight entry while the request is pending');

    gates[0].resolve(jsonResponse(200, { status: 'success', token: 'rotated-token' }));
    const results = await Promise.all(calls);

    assert.equal(refreshCalls, 1, 'no late caller started a second refresh');
    assert.equal(_refreshInFlight.size, 0, 'the coalesced entry was cleaned up');
    assert.equal(state.token, 'rotated-token', 'the rotated bearer is stored once');
    for (const result of results) {
        assert.equal(result.token, 'rotated-token', 'every caller receives the winner result');
    }
});

test('a failed refresh is shared: one request, every caller sees the same error', async () => {
    await core.init(BASE, 'stale-token');
    let refreshCalls = 0;
    globalThis.fetch = async () => {
        refreshCalls += 1;
        return jsonResponse(401, { error: { message: 'expired' } });
    };

    const results = await Promise.all(
        Array.from({ length: PARALLEL }, () => refreshToken()),
    );

    assert.equal(refreshCalls, 1, 'a failing refresh is also coalesced');
    for (const result of results) assert.ok(result.error, 'each caller sees the shared error');
    assert.equal(new Set(results).size, 1, 'every caller receives the exact same result object');
    assert.equal(state.token, 'stale-token', 'a failed refresh leaves the bearer untouched');
});

test('distinct credentials never share an in-flight refresh', async () => {
    await core.init(BASE, 'user-a');
    const aGate = deferred();
    const bGate = deferred();
    let aCalls = 0;
    let bCalls = 0;
    globalThis.fetch = async (_url, opts) => {
        if (String(opts?.headers?.Authorization || '').includes('user-a')) {
            aCalls += 1;
            return aGate.promise;
        }
        bCalls += 1;
        return bGate.promise;
    };

    const fromA = refreshToken();
    await tick();
    assert.equal(aCalls, 1, 'first credential started its refresh');

    state.token = 'user-b';
    const fromB = refreshToken();
    await tick();
    assert.equal(bCalls, 1, 'a different credential starts its OWN refresh, not a shared one');
    assert.equal(_refreshInFlight.size, 2, 'two credentials => two independent in-flight entries');

    aGate.resolve(jsonResponse(200, { status: 'success', token: 'rotated-a' }));
    bGate.resolve(jsonResponse(200, { status: 'success', token: 'rotated-b' }));
    assert.equal((await fromA).token, 'rotated-a');
    assert.equal((await fromB).token, 'rotated-b');
});

test('SingleWinnerDedup: a late finally never evicts a newer winner', async () => {
    const dedup = new SingleWinnerDedup();
    const first = deferred();
    const second = deferred();
    let firstRuns = 0;
    let secondRuns = 0;

    const p1 = dedup.run('cred', () => { firstRuns += 1; return first.promise; });
    await tick(); // work runs in a microtask
    assert.equal(dedup.size, 1);
    assert.equal(dedup.get('cred'), p1, 'the loser receives the winner promise');
    assert.equal(dedup.run('cred', () => { throw new Error('must not run'); }), p1);
    assert.equal(firstRuns, 1, 'only the winner executes work');

    dedup.clear(); // simulate logout / credential switch mid-flight
    const p2 = dedup.run('cred', () => { secondRuns += 1; return second.promise; });
    await tick();
    assert.equal(secondRuns, 1, 'a new winner is installed after invalidation');

    first.resolve('first');
    await p1; // winner-1 finally runs here
    assert.equal(dedup.get('cred'), p2, 'winner-1 settling did not evict winner-2');

    second.resolve('second');
    assert.equal(await p2, 'second');
    assert.equal(dedup.size, 0);
});

test('SingleWinnerDedup: a synchronous throw still cleans up (no stuck entry)', async () => {
    const dedup = new SingleWinnerDedup();
    await assert.rejects(
        dedup.run('cred', () => { throw new Error('boom'); }),
        /boom/,
    );
    assert.equal(dedup.size, 0, 'the entry is removed even when work throws synchronously');
    // A later caller must be able to start a fresh attempt.
    assert.equal(await dedup.run('cred', async () => 'ok'), 'ok');
});
