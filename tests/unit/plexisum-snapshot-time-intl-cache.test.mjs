/**
 * PERF-ZA48: the PlexiSum versions panel formatted one timestamp per snapshot
 * row with `Date.prototype.toLocaleString()`, which constructs a fresh
 * Intl.DateTimeFormat on every row of every panel open. The row now reuses the
 * shared bounded formatter cache in ui/format.js. Scalar assertions only:
 * count real Intl.DateTimeFormat constructions and cache size -- no DOM
 * deep-diff, no timing loop.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { formatSnapshotTime } from '../../src/js/suite/apps/plexisum/workspace/panels-sharing.js';
import {
    DATE_FORMATTER_CACHE_CAP,
    clearDateFormatterCache,
    dateFormatterCache,
} from '../../src/js/ui/format.js';

const OriginalDateTimeFormat = Intl.DateTimeFormat;

/** Count `new Intl.DateTimeFormat` constructions made by a synchronous fn. */
function countFormatterConstructions(fn) {
    let constructions = 0;
    let counting = false;
    class CountingDateTimeFormat extends OriginalDateTimeFormat {
        constructor(...args) {
            super(...args);
            if (counting) constructions += 1;
        }
    }
    Object.defineProperty(Intl, 'DateTimeFormat', {
        value: CountingDateTimeFormat, configurable: true, writable: true,
    });
    try {
        counting = true;
        fn();
        counting = false;
    } finally {
        counting = false;
        Object.defineProperty(Intl, 'DateTimeFormat', {
            value: OriginalDateTimeFormat, configurable: true, writable: true,
        });
    }
    return constructions;
}

/** Count raw `Date.prototype.toLocaleString()` row formats (the old path). */
function countRawRowFormats(fn) {
    const original = Date.prototype.toLocaleString;
    let calls = 0;
    Date.prototype.toLocaleString = function counted(...args) {
        calls += 1;
        return original.apply(this, args);
    };
    try {
        fn();
    } finally {
        Date.prototype.toLocaleString = original;
    }
    return calls;
}

const TS = 1718452800000; // 2024-06-15T12:00:00Z

test.beforeEach(() => clearDateFormatterCache());

test('N snapshot rows cost one Intl formatter, not N', () => {
    const baselineRows = 60;
    const raw = countRawRowFormats(() => {
        for (let i = 0; i < baselineRows; i += 1) new Date(TS).toLocaleString();
    });
    assert.equal(raw, baselineRows, 'baseline: every raw row builds a formatter');

    let out;
    const built = countFormatterConstructions(() => {
        for (let i = 0; i < baselineRows; i += 1) out = formatSnapshotTime(TS);
    });
    assert.equal(built, 1, `${baselineRows} panel rows reuse a single formatter (got ${built})`);
    assert.equal(out, new Date(TS).toLocaleString(), 'output is byte-identical to toLocaleString()');
});

test('distinct snapshot stamps still reuse one bounded formatter', () => {
    const outputs = [];
    const rows = DATE_FORMATTER_CACHE_CAP + 40;
    const built = countFormatterConstructions(() => {
        for (let i = 0; i < rows; i += 1) {
            outputs.push(formatSnapshotTime(TS + i * 86400000));
        }
    });
    assert.equal(built, 1, 'formatter is keyed by call site + options, not by stamp');
    assert.ok(dateFormatterCache.size <= DATE_FORMATTER_CACHE_CAP, 'shared cache stays bounded');
    assert.equal(new Set(outputs).size, outputs.length, 'each distinct stamp emits a distinct label');
});

test('clearing the cache forces exactly one fresh construction', () => {
    const first = formatSnapshotTime(TS);
    clearDateFormatterCache();
    assert.equal(dateFormatterCache.size, 0);
    let second;
    const built = countFormatterConstructions(() => {
        second = formatSnapshotTime(TS);
    });
    assert.equal(second, first, 'label stable across invalidation');
    assert.equal(built, 1, 'the shared formatter is rebuilt exactly once');
});
