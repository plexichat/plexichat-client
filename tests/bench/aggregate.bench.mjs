/**
 * Aggregate functions - per-function benchmarks over a 100,000-cell sheet.
 * Range-based aggregates walk the whole 100k range in a single evaluation.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench SUM over 100k cells', (t) => {
    benchCase(t, 'SUM', '=SUM(A1:A100000)', r, { cells: 100000, iterations: 20, check: (v) => assert.ok(v > 5e9) });
});

test('bench AVERAGE over 100k cells', (t) => {
    benchCase(t, 'AVERAGE', '=AVERAGE(A1:A100000)', r, { cells: 100000, iterations: 20, check: (v) => assert.ok(v > 49900 && v < 50100) });
});

test('bench COUNT over 100k cells', (t) => {
    benchCase(t, 'COUNT', '=COUNT(A1:A100000)', r, { cells: 100000, iterations: 20, check: (v) => assert.equal(v, 100000) });
});

test('bench COUNTA over 100k cells', (t) => {
    benchCase(t, 'COUNTA', '=COUNTA(A1:A100000)', r, { cells: 100000, iterations: 20, check: (v) => assert.equal(v, 100000) });
});

test('bench MIN over 100k cells', (t) => {
    benchCase(t, 'MIN', '=MIN(A1:A100000)', r, { cells: 100000, iterations: 20, check: (v) => assert.equal(v, 1) });
});

test('bench MAX over 100k cells', (t) => {
    benchCase(t, 'MAX', '=MAX(A1:A100000)', r, { cells: 100000, iterations: 20, check: (v) => assert.equal(v, 100000) });
});

test('bench PRODUCT over 100k cells', (t) => {
    benchCase(t, 'PRODUCT', '=PRODUCT(C1:C1000)', r, { cells: 1000, iterations: 20, check: (v) => assert.ok(v > 0) });
});

test('bench COUNTBLANK', (t) => {
    benchCase(t, 'COUNTBLANK', '=COUNTBLANK(A1:A1000)', r, { cells: 1000, iterations: 20, check: (v) => assert.equal(typeof v, 'number') });
});

test('bench SUMPRODUCT over 100k cells', (t) => {
    benchCase(t, 'SUMPRODUCT', '=SUMPRODUCT(A1:A100000, B1:B100000)', r, { cells: 200000, iterations: 20, check: (v) => assert.ok(v > 0) });
});

test('bench SUMIF over 100k cells', (t) => {
    benchCase(t, 'SUMIF', '=SUMIF(A1:A100000, ">50000")', r, { cells: 100000, iterations: 20, check: (v) => assert.ok(v > 0) });
});

test('bench COUNTIF over 100k cells', (t) => {
    benchCase(t, 'COUNTIF', '=COUNTIF(A1:A100000, ">50000")', r, { cells: 100000, iterations: 20, check: (v) => assert.equal(v, 50000) });
});

test('bench AVERAGEIF over 100k cells', (t) => {
    benchCase(t, 'AVERAGEIF', '=AVERAGEIF(A1:A100000, ">50000")', r, { cells: 100000, iterations: 20, check: (v) => assert.ok(v > 75000) });
});

test('bench SUMIFS over 100k cells', (t) => {
    benchCase(t, 'SUMIFS', '=SUMIFS(A1:A100000, B1:B100000, ">150000")', r, { cells: 200000, iterations: 20, check: (v) => assert.ok(v > 0) });
});

test('bench COUNTIFS over 100k cells', (t) => {
    benchCase(t, 'COUNTIFS', '=COUNTIFS(A1:A100000, ">50000", B1:B100000, ">150000")', r, { cells: 200000, iterations: 20, check: (v) => assert.ok(v > 0) });
});

test('bench AVERAGEIFS over 100k cells', (t) => {
    benchCase(t, 'AVERAGEIFS', '=AVERAGEIFS(A1:A100000, B1:B100000, ">150000")', r, { cells: 200000, iterations: 20, check: (v) => assert.ok(v > 0) });
});
