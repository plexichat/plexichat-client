/**
 * Date & time functions - per-function benchmarks over a 100,000-cell sheet.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench DATE', (t) => {
    benchCase(t, 'DATE', '=DATE(2024, 1, 15)', r, { check: (v) => assert.equal(v, 45306) });
});

test('bench YEAR', (t) => {
    benchCase(t, 'YEAR', '=YEAR(F1)', r, { check: (v) => assert.equal(v, 2024) });
});

test('bench MONTH', (t) => {
    benchCase(t, 'MONTH', '=MONTH(F1)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench DAY', (t) => {
    benchCase(t, 'DAY', '=DAY(F1)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench DAYS', (t) => {
    benchCase(t, 'DAYS', '=DAYS(F100000, F1)', r, { check: (v) => assert.equal(v, 99999) });
});

test('bench EOMONTH', (t) => {
    // 2024 is a leap year: Jan 31 + 1 month = Feb 29 (serial 45351)
    benchCase(t, 'EOMONTH', '=EOMONTH(F1, 1)', r, { check: (v) => assert.equal(v, 45351) });
});

test('bench EDATE', (t) => {
    // Jan 1 2024 + 3 months = Apr 1 2024 (serial 45383)
    benchCase(t, 'EDATE', '=EDATE(F1, 3)', r, { check: (v) => assert.equal(v, 45383) });
});

test('bench WEEKDAY', (t) => {
    benchCase(t, 'WEEKDAY', '=WEEKDAY(F1, 2)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench WEEKNUM', (t) => {
    benchCase(t, 'WEEKNUM', '=WEEKNUM(F1)', r, { check: (v) => assert.equal(typeof v, 'number') });
});

test('bench NETWORKDAYS', (t) => {
    // Loops over each day in the span (~1000 days), so a smaller iteration
    // count keeps the per-test runtime sane while still covering 100k cells
    // of equivalent work.
    benchCase(t, 'NETWORKDAYS', '=NETWORKDAYS(F1, F1000)', r, { iterations: 100, check: (v) => assert.ok(v > 700) });
});

test('bench WORKDAY', (t) => {
    // Mon Jan 1 2024 + 10 working days = Mon Jan 15 2024 (serial 45306)
    benchCase(t, 'WORKDAY', '=WORKDAY(F1, 10)', r, { check: (v) => assert.equal(v, 45306) });
});

test('bench TODAY', (t) => {
    benchCase(t, 'TODAY', '=TODAY()', r, { check: (v) => assert.ok(v > 45000) });
});

test('bench NOW', (t) => {
    benchCase(t, 'NOW', '=NOW()', r, { check: (v) => assert.ok(v > 45000) });
});

test('bench HOUR', (t) => {
    benchCase(t, 'HOUR', '=HOUR(0.5)', r, { check: (v) => assert.equal(v, 12) });
});

test('bench MINUTE', (t) => {
    benchCase(t, 'MINUTE', '=MINUTE(0.5)', r, { check: (v) => assert.equal(v, 0) });
});

test('bench SECOND', (t) => {
    benchCase(t, 'SECOND', '=SECOND(0.5)', r, { check: (v) => assert.equal(v, 0) });
});

test('bench TIME', (t) => {
    benchCase(t, 'TIME', '=TIME(14, 30, 0)', r, { check: (v) => assert.ok(v > 0.5 && v < 1) });
});

test('bench DATEVALUE', (t) => {
    benchCase(t, 'DATEVALUE', '=DATEVALUE("2024-01-15")', r, { check: (v) => assert.equal(v, 45306) });
});
