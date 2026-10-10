// Pins the ETag revalidation path of api/core.js request().
//
// Regression: the fresh-cache lookup drops an expired entry, yet the request
// still carried If-None-Match from the remembered ETag alone. The server then
// replied 304 with no body, the stale-body lookup found nothing (the entry had
// already been deleted), and the code fell through to response.json() on an
// empty body — resolving {error:{code:304}} and never repopulating the cache,
// so every later GET repeated the same failure for the rest of the session.
//
// The fix only sends the conditional header when a body is still remembered,
// and answers a 304 from that body (refreshing its TTL) when the in-memory
// lookup is empty.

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

const ENDPOINT = '/users/@me';
const KEY = `GET:${ENDPOINT}`;

beforeEach(() => {
    core._cache.clear();
    core._etagCache.clear();
    window.localStorage.clear();
    core.cancelScheduledPersistentSave();
});

afterEach(() => {
    core.cancelScheduledPersistentSave();
});

function okWithEtag(body) {
    return {
        status: 200,
        headers: { get: (name) => (name.toLowerCase() === 'etag' ? '"v1"' : null) },
        json: async () => body,
    };
}

// A real 304 has no body: response.json() rejects.
function notModified() {
    return {
        status: 304,
        headers: { get: () => null },
        json: async () => {
            throw new SyntaxError('Unexpected end of JSON input');
        },
    };
}

test('a 304 after the cached body expired is served from the remembered body', async () => {
    const calls = [];
    globalThis.fetch = async (_url, options) => {
        calls.push(options);
        return calls.length === 1 ? okWithEtag({ id: 7, theme: 'ocean' }) : notModified();
    };

    const first = await core.request('GET', ENDPOINT);
    assert.deepEqual(first, { id: 7, theme: 'ocean' });
    assert.ok(core._cache.has(KEY), 'the 200 body is cached');
    assert.equal(core._etagCache.get(KEY), '"v1"');

    // Expire the entry WITHOUT deleting it (a clock advance), which is the
    // state that reaches the network revalidation path.
    core._cache.get(KEY).expires = Date.now() - 1;

    const second = await core.request('GET', ENDPOINT);
    assert.deepEqual(
        second,
        { id: 7, theme: 'ocean' },
        'the 304 must resolve to the cached body, not {error:{code:304}}',
    );
    assert.equal(calls.length, 2, 'the second call actually hit the network');
    assert.equal(
        calls[1].headers['If-None-Match'],
        '"v1"',
        'the conditional header is sent when a body is available to answer the 304',
    );
});

test('no conditional request is sent when the body is no longer remembered', async () => {
    // An ETag is remembered but its body is gone.
    core._etagCache.set(KEY, '"v1"');

    let sawConditional = false;
    globalThis.fetch = async (_url, options) => {
        if (options.headers['If-None-Match']) sawConditional = true;
        return okWithEtag({ ok: true });
    };

    const result = await core.request('GET', ENDPOINT);
    assert.deepEqual(result, { ok: true });
    assert.equal(
        sawConditional,
        false,
        'a bodyless ETag must not trigger If-None-Match',
    );
});
