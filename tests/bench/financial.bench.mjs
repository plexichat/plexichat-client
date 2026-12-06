/**
 * Financial functions - per-function benchmarks over a 100,000-cell sheet.
 * Cash-flow functions (IRR/MIRR/XNPV) use a small dedicated worksheet with
 * a sign change so the solvers converge deterministically.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

// Cash-flow worksheet: -1000 upfront, then 300/400/500/600 (has a sign
// change, so IRR/MIRR converge). Column B holds payment dates for XNPV.
const flowCells = new Map([
    ['0:0', { value_type: 'number', value: -1000 }],
    ['1:0', { value_type: 'number', value: 300 }],
    ['2:0', { value_type: 'number', value: 400 }],
    ['3:0', { value_type: 'number', value: 500 }],
    ['4:0', { value_type: 'number', value: 600 }],
    ['0:1', { value_type: 'date', value: 45292 }],
    ['1:1', { value_type: 'date', value: 45657 }],
    ['2:1', { value_type: 'date', value: 46022 }],
]);
const rFlow = makeResolver(flowCells);

test('bench PMT', (t) => {
    benchCase(t, 'PMT', '=PMT(0.01, 12, 1000)', r, { check: (v) => assert.ok(v < 0) });
});

test('bench IPMT', (t) => {
    // First-period interest on a 1000 loan at 1% = 10 (positive)
    benchCase(t, 'IPMT', '=IPMT(0.01, 1, 12, 1000)', r, { check: (v) => assert.ok(Math.abs(v - 10) < 1e-9) });
});

test('bench PPMT', (t) => {
    benchCase(t, 'PPMT', '=PPMT(0.01, 1, 12, 1000)', r, { check: (v) => assert.ok(v < 0) });
});

test('bench FV', (t) => {
    benchCase(t, 'FV', '=FV(0.05, 10, -100)', r, { check: (v) => assert.ok(v > 1000) });
});

test('bench PV', (t) => {
    benchCase(t, 'PV', '=PV(0.05, 10, -100)', r, { check: (v) => assert.ok(v > 700) });
});

test('bench NPV', (t) => {
    benchCase(t, 'NPV', '=NPV(0.1, 100, 100, 100)', r, { check: (v) => assert.ok(v > 200) });
});

test('bench IRR over a cash-flow range', (t) => {
    benchCase(t, 'IRR', '=IRR(A1:A5)', rFlow, { cells: 5, iterations: 20, check: (v) => assert.ok(v > 0.1 && v < 0.3) });
});

test('bench MIRR over a cash-flow range', (t) => {
    // FV(300,400,500 at 12%) = 1324.32, PV(-1000) = -1000,
    // MIRR = (1324.32/1000)^(1/3) - 1 ~= 0.098
    benchCase(t, 'MIRR', '=MIRR(A1:A4, 0.1, 0.12)', rFlow, { cells: 4, iterations: 20, check: (v) => assert.ok(v > 0.05 && v < 0.15) });
});

test('bench RATE', (t) => {
    benchCase(t, 'RATE', '=RATE(12, -88.85, 1000)', r, { check: (v) => assert.ok(Math.abs(v - 0.01) < 0.005) });
});

test('bench NPER', (t) => {
    benchCase(t, 'NPER', '=NPER(0.01, -88.85, 1000)', r, { check: (v) => assert.ok(Math.abs(v - 12) < 0.5) });
});

test('bench XNPV over a cash-flow range', (t) => {
    // -1000 + 300/1.1 + 400/1.1^2 ~= -396.7 (negative at 10% discount)
    benchCase(t, 'XNPV', '=XNPV(0.1, A1:A3, B1:B3)', rFlow, { cells: 6, iterations: 20, check: (v) => assert.ok(v < 0) });
});

test('bench SLN', (t) => {
    benchCase(t, 'SLN', '=SLN(10000, 1000, 5)', r, { check: (v) => assert.equal(v, 1800) });
});

test('bench SYD', (t) => {
    benchCase(t, 'SYD', '=SYD(10000, 1000, 5, 1)', r, { check: (v) => assert.equal(v, 3000) });
});

test('bench DB', (t) => {
    benchCase(t, 'DB', '=DB(10000, 1000, 5, 1)', r, { check: (v) => assert.ok(v > 0) });
});
