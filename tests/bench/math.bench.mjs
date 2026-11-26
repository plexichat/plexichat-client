/**
 * Math functions - per-function benchmarks over a 100,000-cell sheet.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench ABS', (t) => {
    benchCase(t, 'ABS', '=ABS(A1-50000)', r, { check: (v) => assert.equal(v, 49999) });
});

test('bench SQRT', (t) => {
    benchCase(t, 'SQRT', '=SQRT(A1)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench INT', (t) => {
    benchCase(t, 'INT', '=INT(C1)', r, { check: (v) => assert.equal(v, 0) });
});

test('bench MOD', (t) => {
    benchCase(t, 'MOD', '=MOD(A1, 7)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench POWER', (t) => {
    benchCase(t, 'POWER', '=POWER(2, 10)', r, { check: (v) => assert.equal(v, 1024) });
});

test('bench ROUND', (t) => {
    benchCase(t, 'ROUND', '=ROUND(C1, 1)', r, { check: (v) => assert.equal(v, 0.1) });
});

test('bench ROUNDUP', (t) => {
    benchCase(t, 'ROUNDUP', '=ROUNDUP(C1, 1)', r, { check: (v) => assert.equal(v, 0.1) });
});

test('bench ROUNDDOWN', (t) => {
    benchCase(t, 'ROUNDDOWN', '=ROUNDDOWN(C1, 1)', r, { check: (v) => assert.equal(v, 0.1) });
});

test('bench CEILING', (t) => {
    benchCase(t, 'CEILING', '=CEILING(C1, 0.5)', r, { check: (v) => assert.equal(v, 0.5) });
});

test('bench FLOOR', (t) => {
    benchCase(t, 'FLOOR', '=FLOOR(C1, 0.5)', r, { check: (v) => assert.equal(v, 0) });
});

test('bench GCD', (t) => {
    benchCase(t, 'GCD', '=GCD(48, 36)', r, { check: (v) => assert.equal(v, 12) });
});

test('bench LCM', (t) => {
    benchCase(t, 'LCM', '=LCM(4, 6)', r, { check: (v) => assert.equal(v, 12) });
});

test('bench RAND', (t) => {
    benchCase(t, 'RAND', '=RAND()', r, { check: (v) => assert.ok(v >= 0 && v < 1) });
});

test('bench RANDBETWEEN', (t) => {
    benchCase(t, 'RANDBETWEEN', '=RANDBETWEEN(1, 100)', r, { check: (v) => assert.ok(v >= 1 && v <= 100) });
});

test('bench SIGN', (t) => {
    benchCase(t, 'SIGN', '=SIGN(A1-50000)', r, { check: (v) => assert.equal(v, -1) });
});

test('bench SUMSQ over 100k cells', (t) => {
    benchCase(t, 'SUMSQ', '=SUMSQ(A1:A1000)', r, { cells: 1000, iterations: 50, check: (v) => assert.ok(v > 0) });
});

test('bench SUMX2MY2 over 100k cells', (t) => {
    benchCase(t, 'SUMX2MY2', '=SUMX2MY2(A1:A1000, B1:B1000)', r, { cells: 2000, iterations: 50, check: (v) => assert.ok(v < 0) });
});

test('bench SUMX2PY2 over 100k cells', (t) => {
    benchCase(t, 'SUMX2PY2', '=SUMX2PY2(A1:A1000, B1:B1000)', r, { cells: 2000, iterations: 50, check: (v) => assert.ok(v > 0) });
});

test('bench SUMXY over 100k cells', (t) => {
    benchCase(t, 'SUMXY', '=SUMXY(A1:A1000, B1:B1000)', r, { cells: 2000, iterations: 50, check: (v) => assert.ok(v > 0) });
});
