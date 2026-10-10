/**
 * Trig functions - per-function benchmarks over a 100,000-cell sheet.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench PI', (t) => {
    benchCase(t, 'PI', '=PI()', r, { check: (v) => assert.equal(v, Math.PI) });
});

test('bench RADIANS', (t) => {
    benchCase(t, 'RADIANS', '=RADIANS(180)', r, { check: (v) => assert.equal(v, Math.PI) });
});

test('bench DEGREES', (t) => {
    benchCase(t, 'DEGREES', '=DEGREES(PI())', r, { check: (v) => assert.equal(v, 180) });
});

test('bench SIN', (t) => {
    benchCase(t, 'SIN', '=SIN(C1)', r, { check: (v) => assert.ok(Math.abs(v - Math.sin(0.1)) < 1e-12) });
});

test('bench COS', (t) => {
    benchCase(t, 'COS', '=COS(C1)', r, { check: (v) => assert.ok(Math.abs(v - Math.cos(0.1)) < 1e-12) });
});

test('bench TAN', (t) => {
    benchCase(t, 'TAN', '=TAN(C1)', r, { check: (v) => assert.ok(Math.abs(v - Math.tan(0.1)) < 1e-12) });
});

test('bench ASIN', (t) => {
    benchCase(t, 'ASIN', '=ASIN(0.5)', r, { check: (v) => assert.ok(Math.abs(v - Math.asin(0.5)) < 1e-12) });
});

test('bench ACOS', (t) => {
    benchCase(t, 'ACOS', '=ACOS(0.5)', r, { check: (v) => assert.ok(Math.abs(v - Math.acos(0.5)) < 1e-12) });
});

test('bench ATAN', (t) => {
    benchCase(t, 'ATAN', '=ATAN(1)', r, { check: (v) => assert.ok(Math.abs(v - Math.atan(1)) < 1e-12) });
});

test('bench ATAN2', (t) => {
    benchCase(t, 'ATAN2', '=ATAN2(1, 1)', r, { check: (v) => assert.ok(Math.abs(v - Math.atan2(1, 1)) < 1e-12) });
});

test('bench SINH', (t) => {
    benchCase(t, 'SINH', '=SINH(C1)', r, { check: (v) => assert.ok(Math.abs(v - Math.sinh(0.1)) < 1e-12) });
});

test('bench COSH', (t) => {
    benchCase(t, 'COSH', '=COSH(C1)', r, { check: (v) => assert.ok(Math.abs(v - Math.cosh(0.1)) < 1e-12) });
});

test('bench TANH', (t) => {
    benchCase(t, 'TANH', '=TANH(C1)', r, { check: (v) => assert.ok(Math.abs(v - Math.tanh(0.1)) < 1e-12) });
});
