import test from 'node:test';
import assert from 'node:assert/strict';

import {
    THREAD_TIMESTAMP_CACHE_CAP,
    threadTimestampCache,
    threadTimestampStats,
    clearThreadTimestampCache,
    formatThreadTimestamp,
} from '../../src/js/features/thread.js';

// Mid-2024 so the calendar year is stable in every timezone.
const BASE_MS = 1718452800000;

// PERF-ZA39: thread message timestamps are memoized across re-renders.
// Scalar assertions only: count Date.prototype.toLocaleString() calls (each
// one constructs a fresh Intl.DateTimeFormat) and the bounded cache stats.
test('thread timestamps reuse a bounded cached label across repeated re-renders', () => {
    clearThreadTimestampCache();
    const realToLocaleString = Date.prototype.toLocaleString;
    let formatCalls = 0;
    Date.prototype.toLocaleString = function countedToLocaleString(...args) {
        formatCalls += 1;
        return realToLocaleString.apply(this, args);
    };
    try {
        const first = formatThreadTimestamp(BASE_MS);
        assert.match(first, /2024/, 'cold label is a real formatted date');
        assert.equal(formatCalls, 1, 'cold timestamp formats exactly once');

        for (let i = 0; i < 200; i += 1) {
            assert.equal(formatThreadTimestamp(BASE_MS), first, 'label stable across re-renders');
        }
        assert.equal(formatCalls, 1, 'unchanged timestamp formats zero extra times on 200 re-renders');
        assert.equal(threadTimestampStats.misses, 1, 'exactly one cold computation');
        assert.equal(threadTimestampStats.hits, 200, 'all warm re-renders are cache hits');

        // Legacy seconds and digit-only strings normalize to the same scalar
        // key, so they hit the same cached label without re-formatting.
        assert.equal(
            formatThreadTimestamp(String(Math.floor(BASE_MS / 1000))),
            first,
            'legacy seconds string hits the same label'
        );
        assert.equal(formatCalls, 1, 'normalization variants do not re-format');

        // Distinct stamps are each formatted exactly once; the cache is LRU
        // bounded no matter how many rows a hostile thread feed contains.
        clearThreadTimestampCache();
        formatCalls = 0;
        const distinct = THREAD_TIMESTAMP_CACHE_CAP * 3;
        for (let i = 0; i < distinct; i += 1) {
            formatThreadTimestamp(BASE_MS + i * 86400000);
        }
        assert.equal(formatCalls, distinct, 'each distinct timestamp formats exactly once');
        assert.equal(threadTimestampCache.size, THREAD_TIMESTAMP_CACHE_CAP, 'cache fills exactly to cap');
        assert.ok(threadTimestampCache.size <= THREAD_TIMESTAMP_CACHE_CAP, 'cache is bounded');
        assert.ok(threadTimestampStats.evictions > 0, 'LRU evicts at the bound');

        // A changed timestamp is a new key: the new label is visible at once.
        clearThreadTimestampCache();
        const a = formatThreadTimestamp(BASE_MS);
        const b = formatThreadTimestamp(BASE_MS + 86400000);
        assert.notEqual(a, b, 'changed timestamp yields the new formatted date');
    } finally {
        Date.prototype.toLocaleString = realToLocaleString;
        clearThreadTimestampCache();
    }
});
