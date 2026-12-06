// PERF-ZA55: PlexiSuite home/feed/jump cards formatted every card's date with
// `new Date(...).toLocaleDateString()`, constructing a fresh Intl.DateTimeFormat
// per card on every render. Card dates now reuse the shared bounded formatter
// in ui/format.js. Scalar assertions only: count real Intl.DateTimeFormat
// constructions and cache size -- no DOM deep-diff, no timing loop.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    formatSuiteCardDate,
    SUITE_CARD_DATE_FORMAT_KIND,
    SUITE_CARD_DATE_FORMAT_OPTIONS,
} from '../../src/js/suite/launcher/card-date.js';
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

/** Count raw per-card `toLocaleDateString()` calls (the old path). */
function countRawCardFormats(fn) {
    const original = Date.prototype.toLocaleDateString;
    let calls = 0;
    Date.prototype.toLocaleDateString = function counted(...args) {
        calls += 1;
        return original.apply(this, args);
    };
    try {
        fn();
    } finally {
        Date.prototype.toLocaleDateString = original;
    }
    return calls;
}

const TS = 1718452800000; // 2024-06-15T12:00:00Z

test.beforeEach(() => clearDateFormatterCache());

test('N home cards cost one Intl formatter, not N', () => {
    const baselineRows = 60; // MAX_HOME_ITEMS
    const raw = countRawCardFormats(() => {
        for (let i = 0; i < baselineRows; i += 1) new Date(TS).toLocaleDateString();
    });
    assert.equal(raw, baselineRows, 'baseline: every raw card builds a formatter');

    let out;
    const built = countFormatterConstructions(() => {
        for (let i = 0; i < baselineRows; i += 1) out = formatSuiteCardDate(TS);
    });
    assert.equal(built, 1, `${baselineRows} card rows reuse a single formatter (got ${built})`);
    assert.equal(out, new Date(TS).toLocaleDateString(), 'output is byte-identical to toLocaleDateString()');
});

test('distinct card stamps still reuse one bounded formatter', () => {
    const outputs = [];
    const rows = DATE_FORMATTER_CACHE_CAP + 40;
    const built = countFormatterConstructions(() => {
        for (let i = 0; i < rows; i += 1) {
            outputs.push(formatSuiteCardDate(TS + i * 86400000));
        }
    });
    assert.equal(built, 1, 'formatter is keyed by call site + options, not by card stamp');
    assert.ok(dateFormatterCache.size <= DATE_FORMATTER_CACHE_CAP, 'shared cache stays bounded');
    assert.equal(new Set(outputs).size, outputs.length, 'each distinct stamp emits a distinct label');
});

test('numeric, ISO and invalid stamps keep the legacy rendering byte-identical', () => {
    const iso = '2024-06-15T12:00:00Z';
    assert.equal(formatSuiteCardDate(TS), new Date(TS).toLocaleDateString());
    assert.equal(formatSuiteCardDate(iso), new Date(iso).toLocaleDateString());
    // A malformed API value must not throw from the render loop; the shared
    // formatter preserves toLocaleDateString()'s literal "Invalid Date".
    assert.equal(formatSuiteCardDate(String(TS)), new Date(String(TS)).toLocaleDateString());
    assert.equal(formatSuiteCardDate('not-a-date'), new Date('not-a-date').toLocaleDateString());
});

test('home render loops no longer construct a formatter per card', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/launcher/home-view.js', import.meta.url), 'utf8',
    );
    assert.equal(src.includes('toLocaleDateString'), false,
        'no per-card toLocaleDateString() remains in home-view.js');
    assert.equal((src.match(/formatSuiteCardDate\(/g) || []).length, 3,
        'recent, feed and jump-back-in cards all call the shared formatter');
    assert.ok(src.includes("from './card-date.js'"), 'home-view imports the shared formatter');
});

test('formatter options are the bare toLocaleDateString fill-in and stable', () => {
    assert.deepEqual(
        { ...SUITE_CARD_DATE_FORMAT_OPTIONS },
        { year: 'numeric', month: 'numeric', day: 'numeric' },
    );
    assert.equal(Object.isFrozen(SUITE_CARD_DATE_FORMAT_OPTIONS), true, 'options cannot drift');
    assert.equal(typeof SUITE_CARD_DATE_FORMAT_KIND, 'string', 'stable cache call-site key');
});

test('clearing the cache forces exactly one fresh construction', () => {
    const first = formatSuiteCardDate(TS);
    clearDateFormatterCache();
    assert.equal(dateFormatterCache.size, 0);
    let second;
    const built = countFormatterConstructions(() => { second = formatSuiteCardDate(TS); });
    assert.equal(second, first, 'label stable across invalidation');
    assert.equal(built, 1, 'the shared formatter is rebuilt exactly once');
});
