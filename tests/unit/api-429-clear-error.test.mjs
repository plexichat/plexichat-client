// Usability regression: request() used to return the generic "Rate limited"
// for every 429 and never read the response body. A slowmode refusal carries
// a useful message ("Slowmode is enabled. Try again in 4.2s") and a retry_after
// value, so the composer toast was both vague and missing the wait time.
//
// A cooldown of >= 30s is used so request() does not auto-retry (and sleep)
// inside the test — we are pinning the returned error, not the backoff.
import test, { afterEach } from 'node:test';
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

afterEach(() => {
    core._rateLimits.clear();
    core._cache.clear();
});

function rateLimited(body, retryAfterHeader = null) {
    return {
        status: 429,
        headers: {
            get: (name) => {
                const key = name.toLowerCase();
                if (key === 'retry-after') return retryAfterHeader;
                return null;
            },
        },
        json: async () => body,
    };
}

test('a slowmode 429 surfaces the server message and the wait time', async () => {
    globalThis.fetch = async () => rateLimited({
        message: 'Slowmode is enabled. Try again in 35.0s',
        retry_after: 35,
    });

    const result = await core.request('POST', '/channels/9001/messages', { content: 'hi' });
    assert.equal(result.error?.code, 429);
    assert.match(result.error.message, /Slowmode is enabled/);
    assert.match(result.error.message, /Try again in 35\.0s/);
    assert.equal(result.error.retry_after, 35);
});

test('a generic 429 still gets an actionable countdown from the body', async () => {
    globalThis.fetch = async () => rateLimited({
        message: 'You are being rate limited.',
        retry_after: 60,
    });

    const result = await core.request('POST', '/channels/9002/messages', { content: 'hi' });
    assert.equal(result.error?.code, 429);
    assert.match(result.error.message, /rate limited/);
    assert.match(result.error.message, /1m/, '60s is shown as 1m');
    assert.equal(result.error.retry_after, 60);
});

test('a 429 without a JSON body keeps the header-derived countdown', async () => {
    globalThis.fetch = async () => ({
        status: 429,
        headers: { get: (name) => (name.toLowerCase() === 'retry-after' ? '45' : null) },
        json: async () => { throw new SyntaxError('empty body'); },
    });

    const result = await core.request('POST', '/channels/9003/messages', { content: 'hi' });
    assert.equal(result.error?.code, 429);
    assert.match(result.error.message, /too quickly/);
    assert.match(result.error.message, /45s/);
    assert.equal(result.error.retry_after, 45);
});
