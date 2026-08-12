/**
 * Information functions - per-function benchmarks over a 100,000-cell sheet.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench ISBLANK', (t) => {
    benchCase(t, 'ISBLANK', '=ISBLANK(Z1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISNUMBER', (t) => {
    benchCase(t, 'ISNUMBER', '=ISNUMBER(A1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISTEXT', (t) => {
    benchCase(t, 'ISTEXT', '=ISTEXT(D1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISLOGICAL', (t) => {
    benchCase(t, 'ISLOGICAL', '=ISLOGICAL(E1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISEVEN', (t) => {
    benchCase(t, 'ISEVEN', '=ISEVEN(A1)', r, { check: (v) => assert.equal(v, false) });
});

test('bench ISODD', (t) => {
    benchCase(t, 'ISODD', '=ISODD(A1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISERROR', (t) => {
    benchCase(t, 'ISERROR', '=ISERROR(1/0)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISNA', (t) => {
    benchCase(t, 'ISNA', '=ISNA(NA())', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISREF', (t) => {
    benchCase(t, 'ISREF', '=ISREF(A1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISNONTEXT', (t) => {
    benchCase(t, 'ISNONTEXT', '=ISNONTEXT(A1)', r, { check: (v) => assert.equal(v, true) });
});

test('bench ISFORMULA', (t) => {
    benchCase(t, 'ISFORMULA', '=ISFORMULA(A1)', r, { check: (v) => assert.equal(v, false) });
});

test('bench TYPE', (t) => {
    benchCase(t, 'TYPE', '=TYPE(A1)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench N', (t) => {
    benchCase(t, 'N', '=N(A1)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench NA', (t) => {
    benchCase(t, 'NA', '=ISNA(NA())', r, { check: (v) => assert.equal(v, true) });
});

test('bench SHEET', (t) => {
    benchCase(t, 'SHEET', '=SHEET()', r, { check: (v) => assert.equal(v, 1) });
});

test('bench SHEETS', (t) => {
    benchCase(t, 'SHEETS', '=SHEETS()', r, { check: (v) => assert.equal(v, 1) });
});

test('bench INFO', (t) => {
    benchCase(t, 'INFO', '=INFO("system")', r, { check: (v) => assert.equal(typeof v, 'string') });
});
