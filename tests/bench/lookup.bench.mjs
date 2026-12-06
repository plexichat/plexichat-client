/**
 * Lookup functions - per-function benchmarks over a 100,000-cell sheet.
 * Each function gets its own individual test().
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench VLOOKUP in a 100k-row table', (t) => {
    benchCase(t, 'VLOOKUP', '=VLOOKUP(99999, A1:B100000, 2, FALSE)', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(v, 199999) });
});

test('bench VLOOKUP approximate', (t) => {
    benchCase(t, 'VLOOKUP-approx', '=VLOOKUP(75000.5, A1:B100000, 2, TRUE)', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(typeof v, 'number') });
});

test('bench HLOOKUP in a row', (t) => {
    // Row 1 is [1, 100001, 0.1, "item-1", TRUE]; 0.1 lives in column C, so
    // the value on row 2 of column C is C2 = 0.2
    benchCase(t, 'HLOOKUP', '=HLOOKUP(0.1, A1:E2, 2, FALSE)', r, { cells: 10, check: (v) => assert.equal(v, 0.2) });
});

test('bench INDEX over 100k cells', (t) => {
    benchCase(t, 'INDEX', '=INDEX(A1:A100000, 100000)', r, { cells: 100000, iterations: 10, check: (v) => assert.equal(v, 100000) });
});

test('bench MATCH over 100k cells', (t) => {
    benchCase(t, 'MATCH', '=MATCH(99999, A1:A100000, 0)', r, { cells: 100000, iterations: 10, check: (v) => assert.equal(v, 99999) });
});

test('bench INDIRECT', (t) => {
    benchCase(t, 'INDIRECT', '=INDIRECT("A1")', r, { check: (v) => assert.equal(v, 1) });
});

test('bench OFFSET', (t) => {
    benchCase(t, 'OFFSET', '=OFFSET(A1, 99999, 0)', r, { check: (v) => assert.equal(v, 100000) });
});

test('bench LOOKUP over 100k cells', (t) => {
    benchCase(t, 'LOOKUP', '=LOOKUP(99999, A1:A100000, B1:B100000)', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(v, 199999) });
});

test('bench XLOOKUP exact over 100k cells', (t) => {
    benchCase(t, 'XLOOKUP', '=XLOOKUP(99999, A1:A100000, B1:B100000)', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(v, 199999) });
});

test('bench XLOOKUP next-larger mode', (t) => {
    benchCase(t, 'XLOOKUP-next-larger', '=XLOOKUP(75000.5, A1:A100000, B1:B100000, "nf", 1)', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(v, 175001) });
});

test('bench XLOOKUP wildcard mode', (t) => {
    // First row whose value starts with "item-999" is row 999 (A = 999)
    benchCase(t, 'XLOOKUP-wildcard', '=XLOOKUP("item-999*", D1:D100000, A1:A100000, "nf", 2)', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(v, 999) });
});

test('bench XLOOKUP not-found', (t) => {
    benchCase(t, 'XLOOKUP-notfound', '=XLOOKUP(999999, A1:A100000, B1:B100000, "missing")', r, { cells: 200000, iterations: 10, check: (v) => assert.equal(v, 'missing') });
});

test('bench CHOOSE', (t) => {
    benchCase(t, 'CHOOSE', '=CHOOSE(3, "a", "b", A1)', r, { check: (v) => assert.equal(v, 1) });
});
