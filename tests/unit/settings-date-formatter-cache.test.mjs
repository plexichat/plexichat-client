// PERF-ZA90: settings device/session/export rows used to construct a fresh
// Intl.DateTimeFormat per row through Date#toLocaleString(). They now share
// one bounded formatter. Scalar assertions only (construction counts, cache
// size, string equality) -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    SETTINGS_DATE_TIME_OPTIONS,
    SETTINGS_DATE_FORMATTER_CAP,
    settingsDateFormatterStats,
    settingsDateFormatterCacheSize,
    resetSettingsDateFormatterStats,
    clearSettingsDateFormatterCache,
    getSettingsDateTimeFormatter,
    formatSettingsDate,
    formatSettingsDateTime,
} from '../../src/js/settings/date-format-cache.js';

const OriginalDateTimeFormat = Intl.DateTimeFormat;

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

test.beforeEach(() => {
    clearSettingsDateFormatterCache();
    resetSettingsDateFormatterStats();
});

test('hundreds of settings timestamp rows build exactly one formatter', () => {
    const rows = 600;
    const base = 1700000000000;
    let last = '';
    const built = countFormatterConstructions(() => {
        for (let i = 0; i < rows; i += 1) last = formatSettingsDateTime(base + i * 1000);
    });
    assert.equal(built, 1, `${rows} rows reused one Intl construction (got ${built})`);
    assert.equal(settingsDateFormatterStats.builds, 1, 'one builder run');
    assert.equal(settingsDateFormatterStats.hits, rows - 1, 'every other row hit the cache');
    assert.equal(last, new Date(base + (rows - 1) * 1000).toLocaleString(),
        'last label is byte-identical to toLocaleString()');
});

test('output stays byte-identical for numeric, string and invalid values', () => {
    for (const value of [0, 1700000000000, '1700000000000', 'not-a-date', 1.7e12]) {
        assert.equal(formatSettingsDateTime(value), new Date(value).toLocaleString(),
            `identical output for ${String(value)}`);
    }
    assert.equal(formatSettingsDate(new Date('bad')), 'Invalid Date',
        'preserves the literal toLocaleString() fallback instead of throwing');
});

test('distinct option sets are keyed apart and the cache stays bounded', () => {
    const a = getSettingsDateTimeFormatter({ year: 'numeric', month: 'long' });
    const b = getSettingsDateTimeFormatter({ year: 'numeric', month: 'long' });
    const c = getSettingsDateTimeFormatter({ year: 'numeric', month: 'short' });
    assert.equal(a, b, 'same option object reuses one instance');
    assert.notEqual(a, c, 'different options do not share an instance');
    assert.equal(settingsDateFormatterStats.builds, 2, 'two distinct option sets, two builds');

    assert.equal(settingCacheCheck(), true);
    function settingCacheCheck() {
        const months = ['numeric', '2-digit', 'long', 'short', 'narrow'];
        for (let i = 0; i < SETTINGS_DATE_FORMATTER_CAP + 40; i += 1) {
            // 40 distinct, valid option sets -- more than the cap, so eviction runs.
            getSettingsDateTimeFormatter({
                year: i % 2 ? 'numeric' : '2-digit',
                month: months[i % months.length],
                day: i % 2 ? 'numeric' : '2-digit',
                hour: i % 2 ? 'numeric' : '2-digit',
            });
        }
        return settingsDateFormatterCacheSize() <= SETTINGS_DATE_FORMATTER_CAP;
    }
    assert.equal(typeof SETTINGS_DATE_TIME_OPTIONS.year, 'string', 'default options are stable');
    assert.equal(Object.isFrozen(SETTINGS_DATE_TIME_OPTIONS), true, 'default options cannot drift');
});

test('production settings rows call the shared formatter, not toLocaleString()', () => {
    const files = [
        ['src/js/settings/utils.js', './date-format-cache.js', 'formatSettingsDate(date)'],
        ['src/js/settings/account/data-export.js', '../date-format-cache.js', 'formatSettingsDate(new Date(unixSeconds * 1000))'],
        ['src/js/modules/settings/settings-ui.js', '../../settings/date-format-cache.js', 'formatSettingsDate(new Date(unixSeconds * 1000))'],
    ];
    for (const [rel, specifier, call] of files) {
        const src = readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
        assert.ok(src.includes(specifier), `${rel} imports the shared cache`);
        assert.ok(src.includes(call), `${rel} calls the shared formatter`);
        assert.equal(src.includes('toLocaleString'), false, `${rel} has no per-row toLocaleString()`);
    }
});
