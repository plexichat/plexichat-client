// A GET that recovers from a 401 by silently refreshing must not deadlock the
// pending-request dedup.
//
// request() registers its promise in _pendingRequests under `${method}:${endpoint}`
// and, on the auth-critical 401 path, recursed with the SAME cacheKey while that
// entry was still present. The lookup at the top of request() then handed the
// retry its own in-flight promise, so it awaited itself: /users/@me never
// settled, the sign-out branch below never ran, and every later identity check
// for the same endpoint waited on the same dead promise for the life of the page.
// The fix drops the entry before recursing (the non-critical branch already did).
//
// The dedup itself must keep working for genuinely concurrent requests, so both
// behaviours are pinned here.

import test from 'node:test';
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

const { request } = await import('../../src/js/api/core.js');

function jsonResponse(status, body) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: () => null },
        json: async () => body,
    };
}

/** Reject instead of hanging forever, so a regression fails fast and clearly. */
function within(promise, ms, label) {
    return Promise.race([
        promise,
        new Promise((_resolve, reject) => {
            const timer = setTimeout(
                () => reject(new Error(`${label} did not settle within ${ms}ms (deadlock)`)),
                ms,
            );
            timer.unref?.();
        }),
    ]);
}

test('a 401 that triggers a silent refresh resolves instead of awaiting itself', async () => {
    const calls = [];
    globalThis.fetch = async (url, options) => {
        calls.push(`${options.method} ${url}`);
        if (url.endsWith('/auth/refresh')) {
            return jsonResponse(200, { token: 'rotated-token' });
        }
        if (url.endsWith('/users/@me')) {
            const isRetry = calls.filter((call) => call.includes('GET') && call.includes('/users/@me')).length > 1;
            return isRetry
                ? jsonResponse(200, { id: '7', username: 'tester' })
                : jsonResponse(401, { error: { message: 'token rotated' } });
        }
        throw new Error(`unexpected fetch: ${url}`);
    };

    const result = await within(request('GET', '/users/@me'), 2000, '/users/@me');

    assert.deepEqual(result, { id: '7', username: 'tester' }, 'the retried request returns the body');
    assert.equal(
        calls.filter((call) => call.endsWith('/users/@me')).length,
        2,
        'the 401 is retried exactly once',
    );
    assert.ok(
        calls.some((call) => call.endsWith('/auth/refresh')),
        'the retry follows a silent token refresh',
    );
});

test('a settled refresh-retry leaves no pending entry that later GETs wait on', async () => {
    let fetchCount = 0;
    globalThis.fetch = async (url) => {
        if (url.endsWith('/auth/refresh')) return jsonResponse(200, { token: 'rotated-token' });
        fetchCount += 1;
        return jsonResponse(200, { id: String(fetchCount), username: 'tester' });
    };

    // useCache=false so the shared cache (which the 401 retry also does not
    // populate on the first pass) cannot answer for the dedup entry.
    const first = await within(request('GET', '/users/@me', null, false), 2000, 'first /users/@me');
    const second = await within(request('GET', '/users/@me', null, false), 2000, 'second /users/@me');

    assert.equal(fetchCount, 2, 'the later GET starts its own request');
    assert.equal(second.id, '2');
    assert.notEqual(second.id, first.id);
});

test('concurrent identical GETs still share one request', async () => {
    let resolveFetch;
    let fetchCount = 0;
    globalThis.fetch = async () => {
        fetchCount += 1;
        return new Promise((resolve) => {
            resolveFetch = () => resolve(jsonResponse(200, { servers: [1, 2] }));
        });
    };

    const a = request('GET', '/servers');
    const b = request('GET', '/servers');
    // Let both callers reach the dedup lookup before the response lands.
    await Promise.resolve();
    resolveFetch();

    const [first, second] = await within(Promise.all([a, b]), 2000, 'deduped /servers');

    assert.equal(fetchCount, 1, 'one fetch serves both callers');
    assert.deepEqual(first, { servers: [1, 2] });
    assert.deepEqual(second, first);
});
