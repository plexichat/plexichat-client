/**
 * Regression for the formatter memo in ui/format.js.
 *
 * Before: every call that reached an absolute date/time branch called
 * `Date.prototype.toLocaleTimeString` / `toLocaleDateString`, which construct a
 * fresh Intl.DateTimeFormat for every row. Rendering a channel of a few hundred
 * messages paid that constructor cost hundreds of times for the same four
 * option shapes. After: one formatter per (call site, options) pair is reused,
 * and the cache is a bounded LRU.
 *
 * The counter below wraps the real constructor, so this measures actual
 * constructions instead of a noisy timing loop. Only fixed call-site labels and
 * literal option bags are used as keys; the timestamp is passed to `.format()`
 * on every call and the wall-clock-relative labels are recomputed every time,
 * so no cached value can go stale or carry another render's/user's data.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    DATE_FORMATTER_CACHE_CAP,
    clearDateFormatterCache,
    dateFormatterCache,
    formatTimestamp,
    getDateTimeFormatter,
} from '../../src/js/ui/format.js';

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

const PAST_MS = 1718452800000; // 2024-06-15, far enough back for the date branch

test('short-mode rows reuse a single formatter instead of one per row', () => {
    clearDateFormatterCache();
    let outputs;
    const built = countFormatterConstructions(() => {
        outputs = Array.from({ length: 60 }, () => formatTimestamp(PAST_MS, true));
    });

    assert.equal(built, 1, `expected 1 formatter for 60 rows, got ${built}`);
    assert.equal(new Set(outputs).size, 1, 'identical rows must render identically');
    assert.doesNotMatch(outputs[0], /Invalid Date/);
});

test('each absolute-time branch gets exactly one shared formatter', () => {
    clearDateFormatterCache();
    const now = Date.now();
    const built = countFormatterConstructions(() => {
        formatTimestamp(now - 5 * 60 * 1000, true);                   // 24-hour time
        formatTimestamp(now - 3 * 24 * 60 * 60 * 1000);               // weekday + time
        formatTimestamp(now - 12 * 60 * 60 * 1000);                   // time only
        formatTimestamp(PAST_MS);                                     // full date
        formatTimestamp(now - 2 * 60 * 1000);                         // relative: no formatter
        formatTimestamp(now - 2 * 60 * 60 * 1000);                    // relative: no formatter
        formatTimestamp(now + 60 * 24 * 60 * 60 * 1000, false, true); // future date
    });

    // time-24, weekday-time, time, date (shared by past and future rows).
    assert.equal(built, 4, `expected 4 distinct formatters, got ${built}`);
    assert.equal(dateFormatterCache.size, 4);
});

test('the formatter cache is a bounded LRU', () => {
    clearDateFormatterCache();
    const options = { hour: '2-digit', minute: '2-digit', hour12: false };
    for (let i = 0; i < DATE_FORMATTER_CACHE_CAP + 10; i += 1) {
        getDateTimeFormatter(`probe-${i}`, options);
    }

    assert.equal(dateFormatterCache.size, DATE_FORMATTER_CACHE_CAP, 'cap enforced');
    assert.equal(dateFormatterCache.has(`probe-0\u0000${JSON.stringify(options)}`), false,
        'oldest entry evicted');
    assert.equal(
        dateFormatterCache.has(`probe-${DATE_FORMATTER_CACHE_CAP + 9}\u0000${JSON.stringify(options)}`),
        true,
        'newest entry retained',
    );

    // Touch a survivor, overflow again: the touched entry must survive.
    const survivorKey = `probe-${DATE_FORMATTER_CACHE_CAP + 9}\u0000${JSON.stringify(options)}`;
    getDateTimeFormatter(`probe-${DATE_FORMATTER_CACHE_CAP + 9}`, options); // refresh recency
    getDateTimeFormatter('novel-a', options);
    getDateTimeFormatter('novel-b', options);
    assert.equal(dateFormatterCache.has(survivorKey), true, 'recently used entry survived');
});

test('relative labels are recomputed from the timestamp, not cached', () => {
    clearDateFormatterCache();
    const now = Date.now();
    assert.match(formatTimestamp(now - 5 * 60 * 1000), /5m ago/);
    assert.match(formatTimestamp(now - 2 * 60 * 1000), /2m ago/);
    assert.equal(dateFormatterCache.size, 0, 'relative paths allocate no formatter');
});
