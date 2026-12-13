// Regression for the shared Intl formatter in channel-mute-badge.js.
//
// Before: every muted channel row called
// `new Date(mutedUntil).toLocaleTimeString([], {hour, minute})`, and each such
// call constructs a fresh Intl.DateTimeFormat. The channel sidebar is rebuilt
// on gateway updates, so a server with N timed mutes paid N formatter
// constructions per render. After: the immutable formatter is reused from
// ui/format.js's bounded cache; only the row's own Date is passed to
// .format(), so no formatted label can be served to another row or go stale.
//
// Scalar assertions only (construction counts, call counts, string equality).

import test from 'node:test';
import assert from 'node:assert/strict';

import { getChannelMuteBadgeHtml } from '../../src/js/channel-mute-badge.js';
import { clearDateFormatterCache, dateFormatterCache } from '../../src/js/ui/format.js';

const NOW = 1_700_000_000_000; // fixed clock: no wall-clock dependence
const TIME_OPTIONS = { hour: 'numeric', minute: '2-digit' };
const ROWS = 120;

const OriginalDateTimeFormat = Intl.DateTimeFormat;

/** Count Intl.DateTimeFormat constructions made by `fn` (synchronous only). */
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
        value: CountingDateTimeFormat,
        configurable: true,
        writable: true,
    });
    try {
        counting = true;
        fn();
        counting = false;
    } finally {
        counting = false;
        Object.defineProperty(Intl, 'DateTimeFormat', {
            value: OriginalDateTimeFormat,
            configurable: true,
            writable: true,
        });
    }
    return constructions;
}

/** Count Date#toLocaleTimeString calls made by `fn`. */
function countToLocaleTimeStringCalls(fn) {
    const original = Date.prototype.toLocaleTimeString;
    let calls = 0;
    Date.prototype.toLocaleTimeString = function (...args) {
        calls += 1;
        return original.apply(this, args);
    };
    try {
        fn();
    } finally {
        Date.prototype.toLocaleTimeString = original;
    }
    return calls;
}

function mutedChannel(offsetMs) {
    return { notification_muted: true, notification_muted_until: NOW + offsetMs };
}

test.beforeEach(() => clearDateFormatterCache());

test('a full sidebar of muted rows builds one formatter instead of one per row', () => {
    // Baseline: the raw expression the badge used to run, once per row.
    const baselineCalls = countToLocaleTimeStringCalls(() => {
        for (let i = 0; i < ROWS; i += 1) {
            new Date(NOW + (i + 1) * 60_000).toLocaleTimeString([], TIME_OPTIONS);
        }
    });
    assert.equal(baselineCalls, ROWS, 'baseline: every row formats independently');

    const built = countFormatterConstructions(() => {
        for (let i = 0; i < ROWS; i += 1) {
            getChannelMuteBadgeHtml(mutedChannel((i + 1) * 60_000), NOW);
        }
    });
    assert.equal(built, 1, `${ROWS} muted rows reused one Intl construction (got ${built})`);
    assert.equal(dateFormatterCache.size, 1, 'the bounded formatter cache holds one entry');

    const afterCalls = countToLocaleTimeStringCalls(() => {
        for (let i = 0; i < ROWS; i += 1) {
            getChannelMuteBadgeHtml(mutedChannel((i + 1) * 60_000), NOW);
        }
    });
    assert.equal(afterCalls, 0, 'the badge no longer constructs a formatter via toLocaleTimeString');
});

test('the title stays byte-identical to toLocaleTimeString for each row', () => {
    for (const offsetMs of [5 * 60_000, 65 * 60_000, 24 * 60 * 60_000]) {
        const until = NOW + offsetMs;
        const html = getChannelMuteBadgeHtml(mutedChannel(offsetMs), NOW);
        const expected = `Muted until ${new Date(until).toLocaleTimeString([], TIME_OPTIONS)}`;
        assert.ok(html.includes(`title="${expected}"`), `row ${offsetMs} renders "${expected}"`);
    }
});

test('each row formats its own instant (no cross-row bleed)', () => {
    const first = getChannelMuteBadgeHtml(mutedChannel(10 * 60_000), NOW);
    const second = getChannelMuteBadgeHtml(mutedChannel(90 * 60_000), NOW);
    assert.notEqual(first, second, 'different mute instants render different titles');
    assert.equal(getChannelMuteBadgeHtml(mutedChannel(10 * 60_000), NOW), first,
        'the same instant is stable across re-renders');
});

test('unmuted or expired rows build no formatter at all', () => {
    const built = countFormatterConstructions(() => {
        for (let i = 0; i < ROWS; i += 1) {
            getChannelMuteBadgeHtml({ notification_muted: false }, NOW);
            getChannelMuteBadgeHtml(mutedChannel(-60_000), NOW); // already expired
        }
    });
    assert.equal(built, 0, 'nothing to format, nothing constructed');
    assert.equal(dateFormatterCache.size, 0, 'the cache stays empty');
});
