/**
 * Advanced (array/dynamic) functions - per-function benchmarks over a
 * 100,000-cell sheet. Array-returning functions are measured with a single
 * evaluation that materialises the full 100k result; scalar ones run 100k
 * times.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench ARRAYFORMULA over 100k rows', (t) => {
    benchCase(t, 'ARRAYFORMULA', '=ARRAYFORMULA(SEQUENCE(100000, 1))', r, { iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000) });
});

test('bench FILTER over 100k rows', (t) => {
    // Column E is boolean (i % 2 === 0) => exactly 50,000 matches
    benchCase(t, 'FILTER', '=FILTER(A1:A100000, E1:E100000)', r, { cells: 200000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 50000) });
});

test('bench SORT over 100k rows', (t) => {
    benchCase(t, 'SORT', '=SORT(A1:A100000)', r, { cells: 100000, iterations: 2, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000 && v[0][0] === 1 && v[99999][0] === 100000) });
});

test('bench UNIQUE over 100k rows', (t) => {
    // Column J only has 50 distinct values
    benchCase(t, 'UNIQUE', '=UNIQUE(J1:J100000)', r, { cells: 100000, iterations: 5, check: (v) => assert.ok(Array.isArray(v) && v.length === 50) });
});

test('bench SEQUENCE 100k', (t) => {
    benchCase(t, 'SEQUENCE', '=SEQUENCE(100000, 1)', r, { iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000) });
});

test('bench RANDARRAY 100k', (t) => {
    benchCase(t, 'RANDARRAY', '=RANDARRAY(100000, 1)', r, { iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000) });
});

test('bench TAKE over 100k rows', (t) => {
    benchCase(t, 'TAKE', '=TAKE(A1:A100000, 1000)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 1000) });
});

test('bench DROP over 100k rows', (t) => {
    benchCase(t, 'DROP', '=DROP(A1:A100000, 99000)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 1000 && v[0][0] === 99001) });
});

test('bench CHOOSECOLS over 100k rows', (t) => {
    benchCase(t, 'CHOOSECOLS', '=CHOOSECOLS(A1:B100000, 2)', r, { cells: 200000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000 && v[0][0] === 100001) });
});

test('bench HSTACK of 1000 rows', (t) => {
    benchCase(t, 'HSTACK', '=HSTACK(A1:A1000, B1:B1000)', r, { cells: 2000, iterations: 5, check: (v) => assert.ok(Array.isArray(v) && v.length === 1000 && v[0][1] === 100001) });
});

test('bench VSTACK of 100k rows', (t) => {
    benchCase(t, 'VSTACK', '=VSTACK(A1:A50000, A50001:A100000)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000) });
});

test('bench WRAPROWS of 1000 cells', (t) => {
    benchCase(t, 'WRAPROWS', '=WRAPROWS(A1:A1000, 100)', r, { cells: 1000, iterations: 5, check: (v) => assert.ok(Array.isArray(v) && v.length === 10) });
});

test('bench WRAPCOLS of 1000 cells', (t) => {
    benchCase(t, 'WRAPCOLS', '=WRAPCOLS(A1:A1000, 100)', r, { cells: 1000, iterations: 5, check: (v) => assert.ok(Array.isArray(v) && v.length === 10) });
});

test('bench TOCOL of 100k cells', (t) => {
    benchCase(t, 'TOCOL', '=TOCOL(A1:B50000)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000) });
});

test('bench TOROW of 100k cells', (t) => {
    benchCase(t, 'TOROW', '=TOROW(A1:B50000)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 1) });
});

test('bench EXPAND of 100k rows', (t) => {
    benchCase(t, 'EXPAND', '=EXPAND(A1:A100000, 100000, 1)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 100000) });
});

test('bench CHOOSEROWS over 100k rows', (t) => {
    benchCase(t, 'CHOOSEROWS', '=CHOOSEROWS(A1:A100000, 50000)', r, { cells: 100000, iterations: 3, check: (v) => assert.ok(Array.isArray(v) && v.length === 1 && v[0][0] === 50000) });
});

test('bench ISOMITTED inside LAMBDA', (t) => {
    benchCase(t, 'ISOMITTED', '=LAMBDA(x, ISOMITTED(x))()', r, { check: (v) => assert.equal(v, true) });
});

test('bench LAMBDA (closure invoke)', (t) => {
    benchCase(t, 'LAMBDA', '=LAMBDA(x, x*2)(21)', r, { check: (v) => assert.equal(v, 42) });
});

test('bench LET (named bindings)', (t) => {
    benchCase(t, 'LET', '=LET(x, 5, y, 7, x*y)', r, { check: (v) => assert.equal(v, 35) });
});
