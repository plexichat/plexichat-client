import test from 'node:test';
import assert from 'node:assert/strict';

import { formatTimestamp } from '../../src/js/ui/format.js';

// 2024-06-15T12:00:00Z: mid-year so the calendar year is stable in every TZ.
const CREATED_AT_MS = 1718452800000;
const CREATED_AT_S = Math.floor(CREATED_AT_MS / 1000);

test('a millisecond timestamp renders as a date, not Invalid Date', () => {
    const out = formatTimestamp(CREATED_AT_MS);
    assert.match(out, /2024/);
    assert.doesNotMatch(out, /Invalid Date/);
});

test('a millisecond timestamp passed as a string renders the same date', () => {
    // The plexiscribe revision history calls formatTimestamp(String(entry.created_at)):
    // `new Date('1718452800000')` is Invalid Date while `new Date(1718452800000)`
    // is valid, so the helper must coerce digit-only strings to Number first.
    assert.equal(formatTimestamp(String(CREATED_AT_MS)), formatTimestamp(CREATED_AT_MS));
    assert.match(formatTimestamp(String(CREATED_AT_MS)), /2024/);
});

test('legacy seconds timestamps keep working as numbers and strings', () => {
    assert.equal(formatTimestamp(CREATED_AT_S), formatTimestamp(CREATED_AT_MS));
    assert.equal(formatTimestamp(String(CREATED_AT_S)), formatTimestamp(CREATED_AT_MS));
});

test('short mode works for string input too', () => {
    const out = formatTimestamp(String(CREATED_AT_MS), true);
    assert.doesNotMatch(out, /Invalid Date/);
    assert.ok(out.length > 0);
});

test('falsy input renders empty and ISO strings still parse', () => {
    assert.equal(formatTimestamp(null), '');
    assert.equal(formatTimestamp(''), '');
    assert.match(formatTimestamp('2024-06-15T12:00:00.000Z'), /2024/);
});

test('unparseable input renders an empty label instead of throwing', () => {
    // Intl.DateTimeFormat#format throws a RangeError on an invalid Date. One
    // malformed created_at (a bad server row, a legacy cached value, a poll
    // ends_at) must not abort the list/panel that is rendering it: the visible
    // label degrades to empty, matching formatAbsoluteTimestamp's contract.
    for (const bad of ['not-a-date', '2024-13-45', NaN, Infinity, {}]) {
        assert.equal(formatTimestamp(bad), '', `full mode: ${String(bad)}`);
        assert.equal(formatTimestamp(bad, true), '', `short mode: ${String(bad)}`);
    }
    // The guard must not poison the shared formatter for later valid rows.
    assert.match(formatTimestamp(CREATED_AT_MS), /2024/);
});
