// Regression: the rate-limit maps cap the NUMBER of buckets, but the bucket
// name itself comes straight from the X-RateLimit-Bucket response header and
// was used verbatim as a Map key (and passed to the modal). A hostile server
// can therefore pin memory with one huge key per slot. Oversized / non-string
// values must fall back to the endpoint.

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

const core = await import('../../src/js/api/core.js');

function responseWithBucket(value) {
    return {
        headers: {
            get: (name) => (name.toLowerCase() === 'x-ratelimit-bucket' ? value : null),
        },
    };
}

test('a normal server bucket is still used as the key', () => {
    core._rateLimits.clear();
    core._updateRateLimitInfo('/mesh/health', responseWithBucket('global-60s'));
    assert.equal(core._rateLimits.has('global-60s'), true);
    assert.equal(core.getRateLimitInfo('/mesh/health').bucket, 'global-60s');
    core._rateLimits.clear();
});

test('an oversized bucket header falls back to the bounded endpoint key', () => {
    core._rateLimits.clear();
    const huge = 'b'.repeat(core.MAX_RATE_LIMIT_BUCKET_CHARS + 1024);
    core._updateRateLimitInfo('/mesh/health', responseWithBucket(huge));

    assert.equal(core._rateLimits.has(huge), false, 'the huge bucket is never stored');
    for (const key of core._rateLimits.keys()) {
        assert.ok(key.length <= core.MAX_RATE_LIMIT_BUCKET_CHARS,
            `stored key of length ${key.length} exceeds the cap`);
    }
    const info = core.getRateLimitInfo('/mesh/health');
    assert.ok(info, 'rate-limit info is still tracked under the endpoint');
    assert.equal(info.bucket, '/mesh/health');
    core._rateLimits.clear();
});

test('a non-string bucket header falls back to the endpoint key', () => {
    core._rateLimits.clear();
    core._updateRateLimitInfo('/mesh/health', responseWithBucket(12345));
    assert.equal(core._rateLimits.has('/mesh/health'), true);
    assert.equal(core.getRateLimitInfo('/mesh/health').bucket, '/mesh/health');
    core._rateLimits.clear();
});
