/**
 * Regression test for cached Intl formatters in
 * src/js/suite/apps/plexisum/dynamic-format.js.
 *
 * formatSmartValue runs once per rendered PlexiSum cell. The original called
 * Number.prototype.toLocaleString / Date.prototype.toLocaleDateString, which
 * build a fresh Intl formatter on every call — a 45-108x slower path than reusing
 * one formatter (see scripts/bench or the before/after in the task report).
 * The memo must keep output byte-identical to the original calls, reuse the
 * formatter across cells/values (no staleness), and stay bounded.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    formatSmartValue,
    smartFormatterCache,
    clearSmartFormatterCache,
    SMART_FORMATTER_CACHE_CAP,
} from '../../src/js/suite/apps/plexisum/dynamic-format.js';

// Reference outputs produced by the original implementation, for the default
// 'en-US' locale. We compare against live toLocaleString calls so the test is
// correct on every runner regardless of its ICU data.
function reference(value, type = null) {
    const detect = (v) => {
        if (v === null || v === undefined || v === '') return 'blank';
        if (typeof v === 'boolean') return 'boolean';
        if (typeof v === 'number') return 'number';
        if (typeof v === 'string') {
            const t = v.trim();
            if (/^-?\d+$/.test(t) || /^-?\d+\.\d+$/.test(t)) return 'number';
            if (/^\$[\d,.]+$/.test(t)) return 'currency';
            if (/^-?\d+(\.\d+)?%$/.test(t)) return 'percent';
            if (/^\d{4}-\d{2}-\d{2}$/.test(t) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(t)) return 'date';
            if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return 'time';
            if (t === 'TRUE' || t === 'FALSE') return 'boolean';
        }
        return 'text';
    };
    const contentType = type || detect(value);
    if (value === null || value === undefined || value === '') return '';
    switch (contentType) {
        case 'number':
            if (typeof value === 'number') {
                return Number.isInteger(value)
                    ? value.toLocaleString('en-US')
                    : value.toLocaleString('en-US', { maximumFractionDigits: 4 });
            }
            return String(value);
        case 'currency': {
            const num = typeof value === 'number' ? value : parseFloat(String(value).replace(/[$,\s]/g, ''));
            return isNaN(num) ? String(value) : num.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
        }
        case 'percent': {
            const pct = typeof value === 'number' ? value : parseFloat(String(value).replace(/[%\s]/g, ''));
            return isNaN(pct) ? String(value) : (pct / 100).toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2 });
        }
        case 'date': {
            const text = String(value);
            let d;
            if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
                const [y, m, day] = text.split('-').map(Number);
                d = new Date(y, m - 1, day);
            } else if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(text)) {
                const [m, day, y] = text.split('/').map(Number);
                d = new Date(y < 100 ? y + 2000 : y, m - 1, day);
            } else {
                d = new Date(text);
            }
            return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }
        case 'time':
            return String(value);
        case 'boolean':
            return value === true || value === 'TRUE' ? 'TRUE' : 'FALSE';
        default:
            return String(value);
    }
}

const cases = [
    [1234567],                  // integer number
    [1234.56789],               // fractional number
    ['$1,234.5'],               // currency string
    [1234.5, 'currency'],       // currency number with explicit type
    ['42.5%'],                  // percent string
    [0.1234, 'percent'],        // percent number with explicit type
    ['2024-06-15'],             // ISO date
    ['6/15/2024'],              // US date
    ['12:30'],                  // time (untouched)
    [true],                     // boolean
    ['hello'],                  // text
    [null],                     // blank
];

test('formatSmartValue output is byte-identical to the original toLocale* calls', () => {
    clearSmartFormatterCache();
    for (const [value, type] of cases) {
        assert.equal(formatSmartValue(value, type || null), reference(value, type || null),
            `value=${JSON.stringify(value)} type=${type}`);
    }
});

test('a reused formatter never returns a stale value across different cells', () => {
    clearSmartFormatterCache();
    const numbers = [1, 22, 333, 4444, 55555];
    for (const n of numbers) assert.equal(formatSmartValue(n), reference(n));
    // Re-run in a different order after the cache is warm.
    for (const n of [...numbers].reverse()) assert.equal(formatSmartValue(n), reference(n));
});

test('only a handful of fixed formatters are cached, and repeated calls do not grow it', () => {
    clearSmartFormatterCache();
    for (let i = 0; i < 1000; i += 1) formatSmartValue(1000 + i);
    for (let i = 0; i < 1000; i += 1) formatSmartValue(1000.5 + i / 3);
    const sizeAfterNumbers = smartFormatterCache.size;
    assert.ok(sizeAfterNumbers >= 1 && sizeAfterNumbers <= 2, `number formatters: ${sizeAfterNumbers}`);
    // More of the same shapes still do not grow the cache.
    for (let i = 0; i < 1000; i += 1) formatSmartValue('$' + i + '.99');
    assert.equal(smartFormatterCache.size, sizeAfterNumbers + 1);
    assert.ok(smartFormatterCache.size <= SMART_FORMATTER_CACHE_CAP);
});

test('cache stays bounded at the cap when many option shapes are requested', () => {
    clearSmartFormatterCache();
    // The public path only ever creates a few shapes; drive the helper through
    // many value/type combinations and assert the cap is never exceeded.
    for (let i = 0; i < 500; i += 1) {
        formatSmartValue(i, 'currency');
        formatSmartValue(i / 7, 'percent');
        formatSmartValue(`2024-01-${String((i % 28) + 1).padStart(2, '0')}`);
    }
    assert.ok(smartFormatterCache.size <= SMART_FORMATTER_CACHE_CAP);
});
