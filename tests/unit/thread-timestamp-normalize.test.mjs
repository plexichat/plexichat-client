import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeThreadTimestamp } from '../../src/js/features/thread.js';

// 2024-06-15T12:00:00Z: mid-year so the calendar year is stable in every TZ.
const CREATED_AT_MS = 1718452800000;
const CREATED_AT_S = Math.floor(CREATED_AT_MS / 1000);

test('a millisecond timestamp normalizes to the right date', () => {
    const out = normalizeThreadTimestamp(CREATED_AT_MS).toLocaleString();
    assert.match(out, /2024/);
    assert.doesNotMatch(out, /Invalid Date/);
});

test('a millisecond timestamp passed as a string renders the same date', () => {
    // Thread messages carry created_at straight from the API payload, which
    // may be String(created_at): `new Date('1718452800000')` is Invalid Date
    // while `new Date(1718452800000)` is valid, so the helper must coerce
    // digit-only strings to Number first.
    assert.equal(
        normalizeThreadTimestamp(String(CREATED_AT_MS)).getTime(),
        normalizeThreadTimestamp(CREATED_AT_MS).getTime()
    );
    assert.match(normalizeThreadTimestamp(String(CREATED_AT_MS)).toLocaleString(), /2024/);
});

test('legacy seconds timestamps keep working as numbers and strings', () => {
    assert.equal(
        normalizeThreadTimestamp(CREATED_AT_S).getTime(),
        normalizeThreadTimestamp(CREATED_AT_MS).getTime()
    );
    assert.equal(
        normalizeThreadTimestamp(String(CREATED_AT_S)).getTime(),
        normalizeThreadTimestamp(CREATED_AT_MS).getTime()
    );
});

test('falsy input yields the epoch date, not Invalid Date', () => {
    for (const input of [0, null, undefined, '']) {
        const date = normalizeThreadTimestamp(input);
        assert.ok(!Number.isNaN(date.getTime()), `expected a valid date for ${String(input)}`);
    }
});
