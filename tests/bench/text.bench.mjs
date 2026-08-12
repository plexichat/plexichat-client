/**
 * Text functions - per-function benchmarks over a 100,000-cell sheet.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench LEN', (t) => {
    benchCase(t, 'LEN', '=LEN(D1)', r, { check: (v) => assert.equal(v, 6) });
});

test('bench UPPER', (t) => {
    benchCase(t, 'UPPER', '=UPPER(D1)', r, { check: (v) => assert.equal(v, 'ITEM-1') });
});

test('bench LOWER', (t) => {
    benchCase(t, 'LOWER', '=LOWER("HELLO")', r, { check: (v) => assert.equal(v, 'hello') });
});

test('bench TRIM', (t) => {
    benchCase(t, 'TRIM', '=TRIM("  hi  ")', r, { check: (v) => assert.equal(v, 'hi') });
});

test('bench LEFT', (t) => {
    benchCase(t, 'LEFT', '=LEFT(D1, 4)', r, { check: (v) => assert.equal(v, 'item') });
});

test('bench RIGHT', (t) => {
    benchCase(t, 'RIGHT', '=RIGHT(D1, 2)', r, { check: (v) => assert.equal(v, '-1') });
});

test('bench MID', (t) => {
    benchCase(t, 'MID', '=MID(D1, 6, 2)', r, { check: (v) => assert.equal(v, '1') });
});

test('bench CONCAT', (t) => {
    benchCase(t, 'CONCAT', '=CONCAT(D1, "-x")', r, { check: (v) => assert.equal(v, 'item-1-x') });
});

test('bench CONCATENATE', (t) => {
    benchCase(t, 'CONCATENATE', '=CONCATENATE(D1, "-", A1)', r, { check: (v) => assert.equal(v, 'item-1-1') });
});

test('bench EXACT', (t) => {
    benchCase(t, 'EXACT', '=EXACT(D1, "item-1")', r, { check: (v) => assert.equal(v, true) });
});

test('bench PROPER', (t) => {
    benchCase(t, 'PROPER', '=PROPER("hello world")', r, { check: (v) => assert.equal(v, 'Hello World') });
});

test('bench SUBSTITUTE', (t) => {
    benchCase(t, 'SUBSTITUTE', '=SUBSTITUTE(D1, "item", "part")', r, { check: (v) => assert.equal(v, 'part-1') });
});

test('bench TEXT', (t) => {
    benchCase(t, 'TEXT', '=TEXT(A1, "0.00")', r, { check: (v) => assert.equal(v, '1.00') });
});

test('bench VALUE', (t) => {
    benchCase(t, 'VALUE', '=VALUE("123.45")', r, { check: (v) => assert.equal(v, 123.45) });
});

test('bench NUMBERVALUE', (t) => {
    benchCase(t, 'NUMBERVALUE', '=NUMBERVALUE("1,234.5")', r, { check: (v) => assert.equal(v, 1234.5) });
});

test('bench FIND', (t) => {
    benchCase(t, 'FIND', '=FIND("-", D1)', r, { check: (v) => assert.equal(v, 5) });
});

test('bench SEARCH', (t) => {
    benchCase(t, 'SEARCH', '=SEARCH("ITEM", D1)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench REPLACE', (t) => {
    benchCase(t, 'REPLACE', '=REPLACE(D1, 1, 4, "part")', r, { check: (v) => assert.equal(v, 'part-1') });
});

test('bench REPT', (t) => {
    benchCase(t, 'REPT', '=REPT("ab", 10)', r, { check: (v) => assert.equal(v, 'abababababababababab') });
});

test('bench CLEAN', (t) => {
    // Backslash-t is NOT a control character, so CLEAN must leave it alone
    benchCase(t, 'CLEAN', '=CLEAN("a\\tb")', r, { check: (v) => assert.equal(v, 'a\\tb') });
});

test('bench T', (t) => {
    benchCase(t, 'T', '=T(D1)', r, { check: (v) => assert.equal(v, 'item-1') });
});

test('bench N', (t) => {
    benchCase(t, 'N', '=N(A1)', r, { check: (v) => assert.equal(v, 1) });
});
