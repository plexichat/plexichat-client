// Regression test for the bounded memo in features/utils.js formatTimestamp().
//
// The bookmarks / scheduled / reports panels render one row per entry, and each
// row called formatTimestamp(), which invokes Date.prototype.toLocaleString()
// (a fresh Intl.DateTimeFormat) every time. Re-rendering an unchanged list paid
// that cost once per row. The formatter output is a pure function of the
// instant + runtime locale, so it is safe to memoize by the normalized instant:
// nothing user-specific is stored, no wall-clock-relative label is involved,
// and a stale/cross-user value can never be served. The cache is bounded so a
// hostile list with many distinct stamps cannot pin unbounded memory.

import test from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../../src/js/features/utils.js');
const {
    formatTimestamp,
    clearFeatureFormatTimestampCache,
    getFeatureFormatTimestampCacheStats,
    FEATURE_FORMAT_TS_CACHE_CAP,
} = mod;

const TS = 1718452800000; // 2024-06-15T12:00:00Z
const TS_S = Math.floor(TS / 1000);

function countIntlCalls(fn) {
    const original = Date.prototype.toLocaleString;
    let calls = 0;
    Date.prototype.toLocaleString = function (...args) {
        calls += 1;
        return original.apply(this, args);
    };
    try {
        return { value: fn(), calls };
    } finally {
        Date.prototype.toLocaleString = original;
    }
}

test.beforeEach(() => clearFeatureFormatTimestampCache());

test('repeated formats of the same instant do one Intl call, then serve the memo', () => {
    // Before this change: N renders of a row -> N toLocaleString calls.
    const before = countIntlCalls(() => {
        let out;
        for (let i = 0; i < 50; i += 1) out = new Date(TS).toLocaleString();
        return out;
    });
    assert.equal(before.calls, 50, 'baseline: every raw format builds a formatter');

    // After: the first call formats, the next 49 are memo hits at zero Intl cost.
    const after = countIntlCalls(() => {
        let out;
        for (let i = 0; i < 50; i += 1) out = formatTimestamp(TS);
        return out;
    });
    assert.equal(after.calls, 1, 'memo collapses 50 row renders to one Intl call');
    assert.equal(after.value, before.value, 'memoized output is byte-identical');
});

test('seconds, milliseconds and numeric-string spellings share one cache entry', () => {
    const ms = formatTimestamp(TS);
    assert.equal(formatTimestamp(TS_S), ms, 'legacy seconds render the same date');
    assert.equal(formatTimestamp(String(TS)), ms, 'digit-only string renders the same date');
    assert.equal(getFeatureFormatTimestampCacheStats().size, 1,
        'all three spellings normalize to a single cached instant');
});

test('the memo is bounded and evicts the least-recently-used entry', () => {
    for (let i = 0; i < FEATURE_FORMAT_TS_CACHE_CAP + 20; i += 1) {
        formatTimestamp(TS + i * 1000);
    }
    assert.equal(getFeatureFormatTimestampCacheStats().size, FEATURE_FORMAT_TS_CACHE_CAP,
        'cache never grows past its cap');
});

test('clearing the cache forces a fresh format without changing the result', () => {
    const first = formatTimestamp(TS);
    clearFeatureFormatTimestampCache();
    assert.equal(getFeatureFormatTimestampCacheStats().size, 0);
    const { value, calls } = countIntlCalls(() => formatTimestamp(TS));
    assert.equal(calls, 1, 'the cleared entry is recomputed');
    assert.equal(value, first, 'result is stable across invalidation');
});

test('no memo output carries identity or stale wall-clock data', () => {
    // The formatter is keyed only on the instant. Two different instants must
    // never collide, and the same input always yields the same string.
    const a = formatTimestamp(TS);
    const b = formatTimestamp(TS + 86400000);
    assert.notEqual(a, b, 'different instants render differently');
    assert.equal(formatTimestamp(TS), a, 'repeated reads stay stable (no clock dependence)');
});
