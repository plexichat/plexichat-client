/**
 * Regression test for the bounded smart-display memo in
 * src/js/suite/apps/plexisum/client-formulas.js.
 *
 * smartDisplayValue() runs once per rendered PlexiSum cell (paintAll walks the
 * whole grid on every sheet load/repaint). Its output is a pure function of the
 * cell value, but recomputing it means running detectContentType()'s regex
 * battery + formatSmartValue() (Date parsing, currency/percent String.replace,
 * Intl dispatch) for every cell on every render. This memo caches that final
 * string by a lossless signature of the value — a different layer from the
 * Intl formatter cache in dynamic-format.js, which still leaves the
 * detection/parsing/dispatch work on the hot path. The display string is
 * cached keyed directly by the cell value (a pure function of it).
 *
 * The memo must keep output byte-identical to a direct formatting path, never
 * serve a stale/cross-cell string, and stay bounded.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    formatSmartValue,
    detectContentType,
} from '../../src/js/suite/apps/plexisum/dynamic-format.js';
import {
    smartDisplayValue,
    SMART_DISPLAY_CACHE_CAP,
    getSmartDisplayCacheStats,
    clearSmartDisplayCache,
} from '../../src/js/suite/apps/plexisum/client-formulas.js';

/** The un-memoized path smartDisplayValue used to take for every cell. */
function directDisplay(value) {
    return formatSmartValue(value, detectContentType(value));
}
function cellOf(value) {
    return { value_type: 'number', value, computed: undefined, formula: null };
}

test('display output is byte-identical to the direct path, warm or cold', () => {
    clearSmartDisplayCache();
    const values = [
        0, -1, 3.14159, 1234567, NaN, Infinity, -0,
        '', 'text', 'hello world', '42', '$1,234.50', '12.5%',
        '2024-06-15', '6/15/2024', '12:30', true, false, null,
    ];
    for (const value of values) {
        assert.ok(smartDisplayValue(cellOf(value)) === directDisplay(value),
            `cold value=${String(value)}`);
    }
    // Re-run in a different order with the cache warm: no stale cross-cell value.
    for (const value of [...values].reverse()) {
        assert.ok(smartDisplayValue(cellOf(value)) === directDisplay(value),
            `warm value=${String(value)}`);
    }
});

test('an unchanged repaint is served from the memo instead of reformatting', () => {
    clearSmartDisplayCache();
    const palette = [];
    for (let i = 0; i < 32; i += 1) {
        palette.push(i < 16 ? 1000 + i : `2024-06-${String(i - 15).padStart(2, '0')}`);
    }
    const distinct = new Set(palette).size;
    assert.ok(distinct === 32);
    const grid = Array.from({ length: 1500 }, (_, i) => cellOf(palette[i % palette.length]));

    for (const cell of grid) smartDisplayValue(cell);
    const first = getSmartDisplayCacheStats();
    assert.ok(first.computations === distinct, `first-render computations=${first.computations}`);

    // Simulate a sheet reload: brand-new cell objects holding the SAME values.
    for (const cell of grid.map((c) => ({ ...c }))) smartDisplayValue(cell);
    const second = getSmartDisplayCacheStats();
    assert.ok(second.computations === distinct,
        `second render must do zero extra formatting work, got +${second.computations - distinct}`);
    assert.ok(second.misses === first.misses, 'no new misses on an unchanged repaint');
    assert.ok(second.hits >= grid.length,
        `expected >= ${grid.length} cache hits, got ${second.hits}`);
    assert.ok(second.hits > first.hits, 'cache hits grow on the repeated render');
});

test('a changed value re-formats and never returns the previous cell string', () => {
    clearSmartDisplayCache();
    const formulaCell = { value_type: 'formula', value: null, formula: 'A1', computed: 10 };
    assert.ok(smartDisplayValue(formulaCell) === directDisplay(10));
    formulaCell.computed = 20;
    assert.ok(smartDisplayValue(formulaCell) === directDisplay(20), 'changed computed value re-formats');
    formulaCell.computed = 10;
    assert.ok(smartDisplayValue(formulaCell) === directDisplay(10), 'restored value is correct from cache');
    assert.ok(getSmartDisplayCacheStats().computations === 2, 'only the two distinct values were computed');
});

test('distinct values (-0, NaN, null, false) keep their own display string', () => {
    clearSmartDisplayCache();
    // -0 and 0 are SameValueZero-equal as Map keys but Intl renders them
    // differently, so -0 must bypass the cache. null/NaN/false/'false' are
    // all distinct keys too.
    assert.ok(smartDisplayValue(cellOf(null)) === '');
    assert.ok(smartDisplayValue(cellOf(NaN)) === 'NaN');
    assert.ok(smartDisplayValue(cellOf(0)) === '0');
    assert.ok(smartDisplayValue(cellOf(-0)) === '-0');
    assert.ok(smartDisplayValue(cellOf(false)) === 'FALSE');
    assert.ok(smartDisplayValue(cellOf('false')) === 'false');
    assert.ok(smartDisplayValue(cellOf(undefined)) === '');
    assert.ok(getSmartDisplayCacheStats().size === 6, 'six distinct value keys cached (-0 bypasses)');
});

test('cheap blank/boolean paths are not pushed through the memo', () => {
    clearSmartDisplayCache();
    assert.ok(smartDisplayValue({ value_type: 'blank', value: null }) === '');
    assert.ok(smartDisplayValue({ value_type: 'boolean', value: true }) === 'TRUE');
    assert.ok(getSmartDisplayCacheStats().computations === 0);
    assert.ok(getSmartDisplayCacheStats().size === 0);
});

test('the display memo stays bounded under many distinct values', () => {
    clearSmartDisplayCache();
    const extra = 200;
    for (let i = 0; i < SMART_DISPLAY_CACHE_CAP + extra; i += 1) {
        smartDisplayValue(cellOf(i));
    }
    const stats = getSmartDisplayCacheStats();
    assert.ok(stats.size <= SMART_DISPLAY_CACHE_CAP, `size=${stats.size} cap=${SMART_DISPLAY_CACHE_CAP}`);
    assert.ok(stats.evictions === extra, `evictions=${stats.evictions}`);
    assert.ok(stats.computations === SMART_DISPLAY_CACHE_CAP + extra);
});
