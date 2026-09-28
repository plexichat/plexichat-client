// The bounded retry used by the idempotent UI mutations (reaction toggle,
// push unregister). A transient failure gets exactly one more attempt; a
// request the server actively refused (4xx) is not retried, and neither is a
// 429 (request() already honours the server's Retry-After).

import test from 'node:test';
import assert from 'node:assert/strict';

import { isRetryableError, retryWhenTransient } from '../../src/js/api/retry.js';

// A zero delay keeps the suite fast while still exercising the retry path.
const FAST = { delayMs: 0 };

test('transport failures, timeouts and 5xx are retryable', () => {
    for (const code of [0, 408, 500, 502, 503, 504]) {
        assert.equal(isRetryableError({ error: { code } }), true, `code ${code}`);
    }
});

test('refusals and rate limits are not retried', () => {
    for (const code of [400, 401, 403, 404, 409, 422, 429]) {
        assert.equal(isRetryableError({ error: { code } }), false, `code ${code}`);
    }
    assert.equal(isRetryableError({ success: true }), false, 'a success is not retryable');
});

test('a transient failure is retried once and the retry wins', async () => {
    let calls = 0;
    const result = await retryWhenTransient(async () => {
        calls += 1;
        return calls === 1 ? { error: { code: 0, message: 'network' } } : { ok: true };
    }, FAST);

    assert.equal(calls, 2);
    assert.deepEqual(result, { ok: true });
});

test('a refusal is returned without a retry', async () => {
    let calls = 0;
    const result = await retryWhenTransient(async () => {
        calls += 1;
        return { error: { code: 403, message: 'no' } };
    }, FAST);

    assert.equal(calls, 1);
    assert.equal(result.error.code, 403);
});

test('a persistent transient failure stops after the attempt budget', async () => {
    let calls = 0;
    const result = await retryWhenTransient(async () => {
        calls += 1;
        return { error: { code: 503, message: 'unavailable' } };
    }, FAST);

    assert.equal(calls, 2, 'one initial attempt plus one retry');
    assert.equal(result.error.code, 503);
});

test('a thrown operation is normalised and retried like a transport failure', async () => {
    let calls = 0;
    const result = await retryWhenTransient(async () => {
        calls += 1;
        if (calls === 1) throw new Error('boom');
        return { ok: true };
    }, FAST);

    assert.equal(calls, 2);
    assert.deepEqual(result, { ok: true });
});
