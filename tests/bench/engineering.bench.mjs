/**
 * Engineering functions - per-function benchmarks over a 100,000-cell sheet.
 * Every engineering function is scalar, so each is evaluated 100k times
 * (100k cells handled per run) and asserted for correctness.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, makeResolver, benchCase } from './helpers.mjs';

const cells = buildSheet();
const r = makeResolver(cells);

test('bench BIN2DEC', (t) => {
    benchCase(t, 'BIN2DEC', '=BIN2DEC("1010")', r, { check: (v) => assert.equal(v, 10) });
});

test('bench DEC2BIN', (t) => {
    benchCase(t, 'DEC2BIN', '=DEC2BIN(10)', r, { check: (v) => assert.equal(v, '1010') });
});

test('bench BIN2HEX', (t) => {
    benchCase(t, 'BIN2HEX', '=BIN2HEX("1010")', r, { check: (v) => assert.equal(v, 'A') });
});

test('bench HEX2BIN', (t) => {
    benchCase(t, 'HEX2BIN', '=HEX2BIN("A")', r, { check: (v) => assert.equal(v, '1010') });
});

test('bench BIN2OCT', (t) => {
    benchCase(t, 'BIN2OCT', '=BIN2OCT("1010")', r, { check: (v) => assert.equal(v, '12') });
});

test('bench OCT2BIN', (t) => {
    benchCase(t, 'OCT2BIN', '=OCT2BIN("12")', r, { check: (v) => assert.equal(v, '1010') });
});

test('bench DEC2HEX', (t) => {
    benchCase(t, 'DEC2HEX', '=DEC2HEX(255)', r, { check: (v) => assert.equal(v, 'FF') });
});

test('bench HEX2DEC', (t) => {
    benchCase(t, 'HEX2DEC', '=HEX2DEC("FF")', r, { check: (v) => assert.equal(v, 255) });
});

test('bench DEC2OCT', (t) => {
    benchCase(t, 'DEC2OCT', '=DEC2OCT(64)', r, { check: (v) => assert.equal(v, '100') });
});

test('bench OCT2DEC', (t) => {
    benchCase(t, 'OCT2DEC', '=OCT2DEC("100")', r, { check: (v) => assert.equal(v, 64) });
});

test('bench HEX2OCT', (t) => {
    benchCase(t, 'HEX2OCT', '=HEX2OCT("FF")', r, { check: (v) => assert.equal(v, '377') });
});

test('bench OCT2HEX', (t) => {
    benchCase(t, 'OCT2HEX', '=OCT2HEX("77")', r, { check: (v) => assert.equal(v, '3F') });
});

test('bench BITAND', (t) => {
    benchCase(t, 'BITAND', '=BITAND(6, 3)', r, { check: (v) => assert.equal(v, 2) });
});

test('bench BITOR', (t) => {
    benchCase(t, 'BITOR', '=BITOR(4, 1)', r, { check: (v) => assert.equal(v, 5) });
});

test('bench BITXOR', (t) => {
    benchCase(t, 'BITXOR', '=BITXOR(5, 3)', r, { check: (v) => assert.equal(v, 6) });
});

test('bench BITLSHIFT', (t) => {
    benchCase(t, 'BITLSHIFT', '=BITLSHIFT(1, 4)', r, { check: (v) => assert.equal(v, 16) });
});

test('bench BITRSHIFT', (t) => {
    benchCase(t, 'BITRSHIFT', '=BITRSHIFT(16, 2)', r, { check: (v) => assert.equal(v, 4) });
});

test('bench COMPLEX', (t) => {
    benchCase(t, 'COMPLEX', '=COMPLEX(1, 2)', r, { check: (v) => assert.equal(v, '1+2i') });
});

test('bench IMABS', (t) => {
    benchCase(t, 'IMABS', '=IMABS("3+4i")', r, { check: (v) => assert.equal(v, 5) });
});

test('bench IMREAL', (t) => {
    benchCase(t, 'IMREAL', '=IMREAL("3+4i")', r, { check: (v) => assert.equal(v, 3) });
});

test('bench IMAGINARY', (t) => {
    benchCase(t, 'IMAGINARY', '=IMAGINARY("3+4i")', r, { check: (v) => assert.equal(v, 4) });
});

test('bench IMCONJUGATE', (t) => {
    benchCase(t, 'IMCONJUGATE', '=IMCONJUGATE("3+4i")', r, { check: (v) => assert.equal(v, '3-4i') });
});

test('bench IMARGUMENT', (t) => {
    benchCase(t, 'IMARGUMENT', '=IMARGUMENT("1+i")', r, { check: (v) => assert.ok(Math.abs(v - Math.PI / 4) < 1e-9) });
});

test('bench IMSUM', (t) => {
    benchCase(t, 'IMSUM', '=IMSUM("1+i", "2+3i")', r, { check: (v) => assert.equal(v, '3+4i') });
});

test('bench IMSUB', (t) => {
    benchCase(t, 'IMSUB', '=IMSUB("3+4i", "2+3i")', r, { check: (v) => assert.equal(v, '1+i') });
});

test('bench IMCOS', (t) => {
    benchCase(t, 'IMCOS', '=IMCOS("1+i")', r, { check: (v) => assert.equal(v, '0.833730025131149-0.988897705762865i') });
});

test('bench IMSIN', (t) => {
    benchCase(t, 'IMSIN', '=IMSIN("1+i")', r, { check: (v) => assert.equal(v, '1.29845758141598+0.634963914784736i') });
});

test('bench IMTAN', (t) => {
    benchCase(t, 'IMTAN', '=IMTAN("1+i")', r, { check: (v) => assert.equal(v, '0.271752585319512+1.08392332733869i') });
});

test('bench IMCSC', (t) => {
    benchCase(t, 'IMCSC', '=IMCSC("1+i")', r, { check: (v) => assert.equal(v, '0.621518017170428-0.303931001628426i') });
});

test('bench IMSEC', (t) => {
    benchCase(t, 'IMSEC', '=IMSEC("1+i")', r, { check: (v) => assert.equal(v, '0.498337030555187+0.591083841721045i') });
});

test('bench IMCOT', (t) => {
    benchCase(t, 'IMCOT', '=IMCOT("1+i")', r, { check: (v) => assert.equal(v, '0.217621561854403-0.868014142895925i') });
});

test('bench IMCOSH', (t) => {
    benchCase(t, 'IMCOSH', '=IMCOSH("1+i")', r, { check: (v) => assert.equal(v, '0.833730025131149+0.988897705762865i') });
});

test('bench IMSINH', (t) => {
    benchCase(t, 'IMSINH', '=IMSINH("1+i")', r, { check: (v) => assert.equal(v, '0.634963914784736+1.29845758141598i') });
});

test('bench IMTANH', (t) => {
    benchCase(t, 'IMTANH', '=IMTANH("1+i")', r, { check: (v) => assert.equal(v, '1.08392332733869+0.271752585319512i') });
});

test('bench IMCSCH', (t) => {
    benchCase(t, 'IMCSCH', '=IMCSCH("1+i")', r, { check: (v) => assert.equal(v, '0.303931001628426-0.621518017170428i') });
});

test('bench IMSECH', (t) => {
    benchCase(t, 'IMSECH', '=IMSECH("1+i")', r, { check: (v) => assert.equal(v, '0.498337030555187-0.591083841721045i') });
});

test('bench IMCOTH', (t) => {
    benchCase(t, 'IMCOTH', '=IMCOTH("1+i")', r, { check: (v) => assert.equal(v, '0.868014142895925-0.217621561854403i') });
});

test('bench IMPRODUCT', (t) => {
    benchCase(t, 'IMPRODUCT', '=IMPRODUCT("1+i", "2+3i")', r, { check: (v) => assert.equal(v, '-1+5i') });
});

test('bench IMDIV', (t) => {
    // The engine normalises the unit imaginary coefficient: -1i prints as -i
    benchCase(t, 'IMDIV', '=IMDIV("4+2i", "1+i")', r, { check: (v) => assert.equal(v, '3-i') });
});

test('bench IMEXP', (t) => {
    benchCase(t, 'IMEXP', '=IMEXP("1+i")', r, { check: (v) => assert.equal(typeof v, 'string') });
});

test('bench IMLOG', (t) => {
    benchCase(t, 'IMLOG', '=IMLOG("1+i")', r, { check: (v) => assert.equal(typeof v, 'string') });
});

test('bench IMSQRT', (t) => {
    benchCase(t, 'IMSQRT', '=IMSQRT("4+0i")', r, { check: (v) => assert.ok(Math.abs(parseFloat(v) - 2) < 1e-9) });
});

test('bench IMMOD', (t) => {
    benchCase(t, 'IMMOD', '=IMMOD("5+3i", "2+1i")', r, { check: (v) => assert.equal(typeof v, 'string') });
});

test('bench BESSELJ', (t) => {
    benchCase(t, 'BESSELJ', '=BESSELJ(1.5, 2)', r, { check: (v) => assert.ok(Math.abs(v - 0.2320876720752149) < 1e-6) });
});

test('bench BESSELY', (t) => {
    // scipy: yv(2, 1.5) = -0.9321937597629739
    benchCase(t, 'BESSELY', '=BESSELY(1.5, 2)', r, { check: (v) => assert.ok(Math.abs(v - (-0.9321937597629739)) < 1e-6) });
});

test('bench ERF', (t) => {
    // Abramowitz & Stegun 7.1.26 approximation: accurate to ~1e-7
    benchCase(t, 'ERF', '=ERF(1)', r, { check: (v) => assert.ok(Math.abs(v - 0.8427007929497149) < 1e-6) });
});

test('bench ERFC', (t) => {
    benchCase(t, 'ERFC', '=ERFC(1)', r, { check: (v) => assert.ok(Math.abs(v - 0.15729920705028513) < 1e-6) });
});

test('bench GESTEP', (t) => {
    benchCase(t, 'GESTEP', '=GESTEP(5, 4)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench DELTA', (t) => {
    benchCase(t, 'DELTA', '=DELTA(5, 5)', r, { check: (v) => assert.equal(v, 1) });
});

test('bench CONVERT', (t) => {
    benchCase(t, 'CONVERT', '=CONVERT(1, "m", "ft")', r, { check: (v) => assert.ok(Math.abs(v - 3.280839895013123) < 1e-9) });
});
