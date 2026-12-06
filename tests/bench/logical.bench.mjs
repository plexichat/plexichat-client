/**
 * Logical functions - per-function benchmarks over a 100,000-cell sheet.
 * Each function gets its own individual test() that measures cells/sec and
 * asserts a correct result within a wall-clock budget.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench IF', (t) => {
    benchCase(t, 'IF', '=IF(A1>50000, "big", "small")', r, { check: (v) => assert.equal(v, 'small') });
});

test('bench AND', (t) => {
    benchCase(t, 'AND', '=AND(A1>0, B1>100000)', r, { check: (v) => assert.equal(v, true) });
});

test('bench OR', (t) => {
    benchCase(t, 'OR', '=OR(A1>100000, B1<0)', r, { check: (v) => assert.equal(v, false) });
});

test('bench NOT', (t) => {
    benchCase(t, 'NOT', '=NOT(A1>0)', r, { check: (v) => assert.equal(v, false) });
});

test('bench IFERROR', (t) => {
    // A1 = 1 => 1/0 throws #DIV/0! which IFERROR catches
    benchCase(t, 'IFERROR', '=IFERROR(1/(A1-1), "oops")', r, { check: (v) => assert.equal(v, 'oops') });
});

test('bench IFNA', (t) => {
    benchCase(t, 'IFNA', '=IFNA(NA(), "missing")', r, { check: (v) => assert.equal(v, 'missing') });
});

test('bench IFS', (t) => {
    benchCase(t, 'IFS', '=IFS(A1<10000, "low", A1<50000, "mid", TRUE, "high")', r, { check: (v) => assert.equal(v, 'low') });
});

test('bench SWITCH', (t) => {
    benchCase(t, 'SWITCH', '=SWITCH(MOD(A1,3), 0, "zero", 1, "one", "other")', r, { check: (v) => assert.equal(v, 'one') });
});

test('bench CHOOSE', (t) => {
    benchCase(t, 'CHOOSE', '=CHOOSE(MOD(A1,3)+1, "a", "b", "c")', r, { check: (v) => assert.equal(v, 'b') });
});

test('bench TRUE', (t) => {
    benchCase(t, 'TRUE', '=TRUE()', r, { check: (v) => assert.equal(v, true) });
});

test('bench FALSE', (t) => {
    benchCase(t, 'FALSE', '=FALSE()', r, { check: (v) => assert.equal(v, false) });
});
