// _rateLimits is keyed by the server-supplied X-RateLimit-Bucket header. A
// server rotating that header on every response grew the Map without limit.
// It must be capped with oldest-first eviction.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const core = await import('../../src/js/api/core.js');

function responseWithBucket(bucket) {
    return {
        headers: {
            get(name) {
                if (name === 'X-RateLimit-Bucket') return bucket;
                if (name === 'X-RateLimit-Remaining') return '5';
                if (name === 'X-RateLimit-Reset') return '100';
                return null;
            },
        },
    };
}

test('rate-limit map is capped', () => {
    for (let i = 0; i < core.MAX_RATE_LIMIT_ENTRIES + 50; i++) {
        core._updateRateLimitInfo(`/endpoint/${i}`, responseWithBucket(`bucket-${i}`));
    }
    assert.ok(core._rateLimits.size <= core.MAX_RATE_LIMIT_ENTRIES,
        `rate-limit map size ${core._rateLimits.size} exceeds cap ${core.MAX_RATE_LIMIT_ENTRIES}`);
    core.clearSessionState();
});
