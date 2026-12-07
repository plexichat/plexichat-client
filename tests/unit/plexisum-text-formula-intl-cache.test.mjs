/**
 * Regression test for cached Intl.NumberFormat in the PlexiSum TEXT() formula.
 *
 * TEXT(value, ',') and TEXT(value, '$') run once per rendered cell, and a
 * PlexiSum grid can hold thousands of cells. The original called
 * Number.prototype.toLocaleString('en-US', options), which constructs a fresh
 * Intl.NumberFormat on every call -- a 13-25x slower path than reusing one
 * formatter. The memo must keep output byte-identical to the original calls,
 * reuse formatters across cells (no staleness), construct only a fixed handful
 * of formatters, and stay bounded.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    TextFunctions,
    getTextNumberFormatter,
    textFormatterCache,
    clearTextFormatterCache,
    TEXT_FORMATTER_CACHE_CAP,
} from '../../src/js/suite/apps/plexisum/formula-engine/functions/text.js';

const COMMA = { maximumFractionDigits: 0 };
const DOLLAR = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

const text = (value, format) => TextFunctions.TEXT([value, format]);
const reference = (value, format) => format === ','
    ? value.toLocaleString('en-US', COMMA)
    : '$' + value.toLocaleString('en-US', DOLLAR);

const VALUES = [0, -0.5, 1, 1234.5678, -1234567.891, 0.005, 999999.999, 1e12, -1e-9, 42];

test('TEXT number formats stay byte-identical to the original toLocaleString calls', () => {
    clearTextFormatterCache();
    for (const v of VALUES) {
        assert.equal(text(v, ','), reference(v, ','), `comma value=${v}`);
        assert.equal(text(v, '$'), reference(v, '$'), `dollar value=${v}`);
    }
});

test('a reused formatter never returns a stale value across different cells', () => {
    clearTextFormatterCache();
    const seq = [1, 22, 333, 4444, 55555, -7, 0.25];
    for (const n of seq) {
        assert.equal(text(n, ','), reference(n, ','));
        assert.equal(text(n, '$'), reference(n, '$'));
    }
    // Re-run in a different order after the cache is warm.
    for (const n of [...seq].reverse()) {
        assert.equal(text(n, ','), reference(n, ','));
        assert.equal(text(n, '$'), reference(n, '$'));
    }
});

test('thousands of cells construct only the two fixed formatters, not one per cell', () => {
    clearTextFormatterCache();
    const Real = Intl.NumberFormat;
    let ctorCalls = 0;
    Intl.NumberFormat = function (...args) { ctorCalls += 1; return new Real(...args); };
    Intl.NumberFormat.prototype = Real.prototype;
    try {
        for (let i = 0; i < 5000; i += 1) {
            const v = (i % 2 === 0 ? 1 : -1) * (i * 1234.5678);
            text(v, i % 2 === 0 ? ',' : '$');
        }
    } finally {
        Intl.NumberFormat = Real;
    }
    // Before the fix this would be 5000; only the ','
    // and '$' option shapes should ever be constructed.
    assert.equal(ctorCalls, 2, `Intl.NumberFormat constructed ${ctorCalls} times`);
    assert.equal(textFormatterCache.size, 2);
    assert.ok(textFormatterCache.size <= TEXT_FORMATTER_CACHE_CAP);
});

test('cache is keyed by options, bounded by the cap, and clearable', () => {
    clearTextFormatterCache();
    // Drive many distinct option shapes through the seam.
    for (let i = 0; i < 200; i += 1) {
        getTextNumberFormatter('en-US', { maximumFractionDigits: i % 20 });
        getTextNumberFormatter('de-DE', { maximumFractionDigits: i % 20 });
    }
    assert.ok(textFormatterCache.size <= TEXT_FORMATTER_CACHE_CAP,
        `cache size ${textFormatterCache.size} exceeds cap ${TEXT_FORMATTER_CACHE_CAP}`);
    assert.ok(textFormatterCache.size > 0);
    clearTextFormatterCache();
    assert.equal(textFormatterCache.size, 0);
});
