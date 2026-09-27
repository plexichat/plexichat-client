/**
 * Differential fuzz: this engine against the server engine, live.
 *
 * The mirror image of the server repository's ``test_sum_cross_engine_fuzz.py``.
 * That one hands a seeded stream of random formulas to this engine under node;
 * this one generates its own seeded stream and hands it to the server engine
 * under python (see ``cross_engine_probe.py``), so a divergence is caught from
 * either side of the pair -- and a checkout that only has this engine can still
 * run the check whenever python and the server repository are present.
 *
 * The stream covers random doubles and random text through the operators and
 * the text, math, logical, date, engineering and complex families: the corners
 * an enumerated alphabet leaves out. The magnitudes run out to the ends of the
 * double range on purpose, which is where the number-to-text rule and the
 * complex overflow rule live.
 *
 * A call-contract stream rides alongside it -- every fixed-arity name at
 * arities zero to four, seeded fractional time serials, and the conversions,
 * criteria ranges and lookups whose error order the two engines have
 * disagreed about -- so the corners the generic draw never reaches are
 * compared from this side too, without needing the server checkout to be
 * present for anything other than the live comparison.
 *
 * A number is compared with the same tolerance the server-side fuzz uses (the
 * transcendental functions call each runtime's own libm, which can differ by
 * one unit in the last place); text, booleans, errors, blanks and exceptions
 * are compared exactly.
 *
 * Run with: node --test tests/unit/formula-cross-engine.test.mjs
 * Set PLEXICHAT_SERVER_PATH (and PLEXICHAT_PYTHON) when the two repositories
 * are not siblings.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE_URL = new URL('./data/formula-parity-cases.json', import.meta.url);
const TABLE = JSON.parse(readFileSync(TABLE_URL));
const PROBE = join(HERE, 'cross_engine_probe.py');
const SERVER_ENTRY = join('src', 'core', 'suite', 'sum', 'formulas.py');

// The fuzz is seeded, so a failure names the formula and both answers and does
// not depend on the run order.
const SEED = 20260925;
const ITERATIONS = 1200;

// The power and root operators get a stream of their own for the same reason
// the Bessel pair did on the server side: the narrow corners are the
// *magnitudes*, and the generic draw above reaches the ends of the double range
// only occasionally and almost never as a base and an exponent that meet on an
// edge. The pairs here are built to land on them -- a base past one with an
// exponent big enough to overflow, a denormal under a root, a negative base
// under a fractional exponent -- which is where the two engines' libm and their
// overflow rules can part company.
const POWER_SEED = 20260927;
const POWER_ITERATIONS = 400;

// The characters both runtimes case-fold and match identically: ASCII, a few
// accented letters, the sharp s and its capital, the micro sign and Greek mu,
// the sigma pair, the dotted/dotless i, and the wildcard characters the
// criteria match on.
const TEXT_ALPHABET = "abcABC 012.*?~-_ßẞåÅµμσςİıéÉ'!@#";

const BINARY_OPERATORS = ['+', '-', '*', '/', '^', '&', '=', '<>', '<', '>', '<=', '>='];
const ONE_ARG = ['LEN', 'UPPER', 'LOWER', 'TRIM', 'CLEAN', 'PROPER', 'VALUE',
    'NUMBERVALUE', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISBLANK', 'N', 'T', 'TYPE',
    'ABS', 'SIGN', 'INT', 'TRUNC', 'SQRT', 'EXP', 'LN', 'LOG10', 'SIN', 'COS', 'TAN',
    'ASIN', 'ACOS', 'ATAN', 'SINH', 'COSH', 'TANH', 'ERF', 'ERFC', 'FACT', 'CHAR',
    'CODE', 'ROUND', 'DATEVALUE', 'DAY', 'MONTH', 'YEAR', 'WEEKDAY', 'SUMSQ',
    'IMABS', 'IMREAL', 'IMAGINARY', 'IMARGUMENT', 'IMSQRT', 'IMEXP', 'IMLOG',
    'IMSINH', 'IMCOSH', 'IMTANH'];
const TWO_ARG = ['POWER', 'MOD', 'SUM', 'AVERAGE', 'MIN', 'MAX', 'PRODUCT', 'COUNT',
    'COUNTA', 'EXACT', 'FIND', 'SEARCH', 'SUBSTITUTE', 'REPT', 'CONCATENATE', 'DAYS',
    'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'LEFT', 'RIGHT', 'DELTA', 'GESTEP', 'BITAND',
    'BITOR', 'BITXOR', 'COMBIN', 'PERMUT', 'IMSUM', 'IMSUB', 'IMPRODUCT', 'IMDIV',
    'IMMOD', 'COMPLEX'];
const THREE_ARG = ['IF', 'MID', 'SUM', 'AVERAGE', 'MAX', 'COUNT', 'REPLACE', 'DATE',
    'TIME', 'IMSUM'];

/**
 * A deterministic 32-bit linear congruential generator.
 * @param {number} seed - The starting state.
 * @returns {() => number} The next value in [0, 1).
 */
function makeRng(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

/**
 * A random double as a literal both tokenizers read the same way.
 *
 * ``toString`` spells the shortest decimal that round-trips, which is also what
 * Python's ``float`` reads, so both engines start from the identical double.
 * The exponent range reaches both ends of a double on purpose.
 * @param {() => number} rng - The generator.
 */
function randomNumber(rng) {
    const roll = rng();
    if (roll < 0.35) return String(Math.floor(rng() * 101) - 50);
    if (roll < 0.65) return String((rng() - 0.5) * 2e4);
    const exponent = rng() < 0.75 ? Math.floor(rng() * 41) - 20 : 300;
    return String((rng() || 0.5) * 2 ** exponent * (rng() < 0.5 ? 1 : -1));
}

/**
 * Random text, quoted for a formula.
 * @param {() => number} rng - The generator.
 */
function randomText(rng) {
    const length = Math.floor(rng() * 9);
    let text = '';
    for (let index = 0; index < length; index += 1) {
        text += TEXT_ALPHABET[Math.floor(rng() * TEXT_ALPHABET.length)];
    }
    return `"${text.replaceAll('"', '""')}"`;
}

function operand(rng) {
    return rng() < 0.5 ? randomNumber(rng) : randomText(rng);
}

/**
 * The seeded formula stream.
 * @returns {string[]} The formulas to compare.
 */
/**
 * A magnitude for the power/root stream: the small integers that make a root
 * exact, the fractions that make a fractional exponent, and a power of two at
 * either end of the range -- the bases and exponents where a power overflows to
 * #NUM! or a root underflows toward a denormal.
 * @param {() => number} rng - The generator.
 */
function powerOperand(rng) {
    const roll = rng();
    if (roll < 0.25) return String(Math.floor(rng() * 21) - 10);
    if (roll < 0.45) return String([0.5, 1.5, 2.0, 0.1, 0.9, -0.5, -2.0][Math.floor(rng() * 7)]);
    if (roll < 0.7) return String(rng() * 2 - 1);
    const exponent = roll < 0.85 ? Math.floor(rng() * 1024) : -Math.floor(rng() * 1075);
    return String(2 ** exponent);
}

/**
 * Powers and roots whose bases and exponents meet the range's ends.
 * @returns {string[]} The formulas to compare.
 */
function powerFormulas() {
    const rng = makeRng(POWER_SEED);
    const generated = [];
    for (let index = 0; index < POWER_ITERATIONS; index += 1) {
        const roll = rng();
        const base = powerOperand(rng);
        const exponent = powerOperand(rng);
        if (roll < 0.4) generated.push(`POWER(${base},${exponent})`);
        else if (roll < 0.7) generated.push(`(${base})^(${exponent})`);
        else if (roll < 0.85) generated.push(`SQRT(${base})`);
        else generated.push(`(${base})^(1/(${exponent}))`);
    }
    return generated;
}

// The call contract gets a stream of its own: the generic draw above only
// calls each function at a valid arity with everyday operands, so it never
// tried a stray argument (the server engine used to answer 1 for ABS(1, 2)),
// a fractional time serial (SECOND rounded where this engine truncates), a
// conversion whose number *and* places are bad (places is coerced first), an
// error written into a criteria range against an error cell, or a lookup over
// a range holding an error cell. A separate seed keeps every other function's
// generated formulas byte-identical.
const CONTRACT_SEED = 20260928;
const CONTRACT_TIME_ITERATIONS = 200;

// Every one-argument name called with two, every two-argument name with
// three, and the optional-argument forms with one too many. The operand is
// always valid, so a wrong arity is the only thing that can fail, which is
// what makes a silently ignored extra argument visible. NOW and TODAY read the
// clock, so they are absent.
const CONTRACT_ARITY_NAMES = ['ABS', 'ACOS', 'ASIN', 'ATAN', 'COS', 'DEGREES',
    'INT', 'ISBLANK', 'ISNUMBER', 'ISTEXT', 'LEN', 'LOWER', 'RADIANS', 'SIN',
    'SQRT', 'TAN', 'TRIM', 'UPPER', 'CEILING', 'COUNTIF', 'FLOOR', 'MOD',
    'POWER', 'ROUND', 'ROUNDDOWN', 'ROUNDUP', 'NETWORKDAYS', 'WORKDAY'];

// Conversions whose number *and* places are bad: places is coerced first, so
// the answer is the places error rather than the number one.
const CONTRACT_ORDER_CALLS = ['BIN2OCT(18,"abc")', 'BIN2OCT(18.985,"abc")',
    'BIN2HEX("101","y")', 'HEX2BIN("12345678901","x")',
    'OCT2BIN("77777777777","z")', 'DEC2BIN(5,"x")'];

// Criteria calls over a computed error (which propagates) and over the error
// cell the shared table's grid holds in A5 (which only fails to match).
const CONTRACT_RANGE_CALLS = ['COUNTIF(1/0,1)', 'SUMIF(1/0,1)',
    'SUMIF(1,1,1/0)', 'SUMIFS(1/0,1,1)', 'COUNTIFS(1/0,1)',
    'COUNTIF(1/0,NA())', 'SUMIF(NA(),1,1/0)', 'COUNTIF(A5,1)', 'SUMIF(A5,1)',
    'COUNTIF(A1:A5,2)', 'SUMIF(A1:A5,1,A1:A5)', 'COUNTIF(INDIRECT("A5"),1)'];

// Lookups over the grid's A1:A5, which holds an error cell the lookup never
// touches, plus the computed-error keys that still propagate out of one.
const CONTRACT_LOOKUP_CALLS = ['INDEX(A1:A5,2)', 'MATCH(2,A1:A5,0)',
    'LOOKUP(2,A1:A5)', 'XLOOKUP(2,A1:A5,A1:A5)',
    'COUNTIF(OFFSET(A1,0,0,5,1),2)', 'INDEX(A1:A3,1/0)',
    'MATCH(1/0,A1:A3,0)'];

/**
 * The call-contract stream: wrong arities, fractional time, conversion order,
 * criteria-range errors and cell-by-cell lookups.
 * @returns {string[]} The formulas to compare.
 */
function contractFormulas() {
    const generated = [];
    for (const name of CONTRACT_ARITY_NAMES) {
        for (let arity = 0; arity <= 4; arity += 1) {
            generated.push(`${name}(${Array(arity).fill('1').join(',')})`);
        }
    }
    const rng = makeRng(CONTRACT_SEED);
    const timeNames = ['HOUR', 'MINUTE', 'SECOND'];
    for (let index = 0; index < CONTRACT_TIME_ITERATIONS; index += 1) {
        const serial = (rng() - 0.5) * 200000 + rng();
        const name = timeNames[Math.floor(rng() * timeNames.length)];
        generated.push(`${name}(${serial})`);
    }
    generated.push(...CONTRACT_ORDER_CALLS);
    generated.push(...CONTRACT_RANGE_CALLS);
    generated.push(...CONTRACT_LOOKUP_CALLS);
    return generated;
}

function formulas() {
    const rng = makeRng(SEED);
    const generated = [];
    for (let index = 0; index < ITERATIONS; index += 1) {
        const roll = rng();
        if (roll < 0.3) {
            const operator = BINARY_OPERATORS[Math.floor(rng() * BINARY_OPERATORS.length)];
            generated.push(`(${operand(rng)})${operator}(${operand(rng)})`);
        } else if (roll < 0.4) {
            generated.push(`${rng() < 0.5 ? '-' : '+'}(${operand(rng)})`);
        } else if (roll < 0.68) {
            const name = ONE_ARG[Math.floor(rng() * ONE_ARG.length)];
            generated.push(`${name}(${operand(rng)})`);
        } else if (roll < 0.9) {
            const name = TWO_ARG[Math.floor(rng() * TWO_ARG.length)];
            generated.push(`${name}(${operand(rng)},${operand(rng)})`);
        } else {
            const name = THREE_ARG[Math.floor(rng() * THREE_ARG.length)];
            generated.push(`${name}(${operand(rng)},${operand(rng)},${operand(rng)})`);
        }
    }
    return generated;
}

/** Turn "A5" into a 0-based {row, col}, as the parity test does. */
function parseRef(ref) {
    const letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
    const digits = ref.replace(/[^0-9]/g, '');
    let column = 0;
    for (const char of letters) column = column * 26 + (char.charCodeAt(0) - 64);
    return { row: Number(digits) - 1, col: column - 1 };
}

const CELLS = new Map();
for (const [ref, entry] of Object.entries(TABLE.grid)) {
    const { row, col } = parseRef(ref);
    const cell = entry && typeof entry === 'object'
        ? { value_type: 'formula', value: null, formula: entry.formula }
        : { value_type: typeof entry, value: entry, formula: null };
    CELLS.set(`${row},${col}`, cell);
}

function resolver(sheet, row, col) {
    return CELLS.get(`${row},${col}`) ?? null;
}

/** Encode a result the way the Python probe does. */
function typed(value) {
    if (typeof value === 'boolean') return { kind: 'boolean', value };
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return { kind: 'nonfinite', value: String(value) };
        return { kind: 'number', value };
    }
    if (value === null || value === undefined) return { kind: 'blank' };
    if (Array.isArray(value)) {
        // A matrix result (FREQUENCY, the dynamic-array family) is compared
        // element by element; without this it fell through to ``text`` and two
        // matching matrices never read as equal.
        return { kind: 'array', value: value.map(typed) };
    }
    if (typeof value === 'string' && value.startsWith('#')) {
        return { kind: 'error', value };
    }
    return { kind: 'text', value };
}

/** Compare two typed results, tolerating a libm ulp on a number. */
function same(ours, theirs) {
    if (ours.kind !== theirs.kind) return false;
    if (ours.kind === 'number') {
        const left = Number(ours.value);
        const right = Number(theirs.value);
        if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
        return Math.abs(left - right) <= 1e-9 + 1e-12 * Math.max(Math.abs(left), Math.abs(right));
    }
    if (ours.kind === 'array') {
        if (ours.value.length !== theirs.value.length) return false;
        return ours.value.every((item, index) => same(item, theirs.value[index]));
    }
    return ours.value === theirs.value;
}

function describe(result) {
    if (result.kind === 'blank') return 'blank';
    return `${result.kind}:${result.value}`;
}

/** The server checkout: PLEXICHAT_SERVER_PATH, or a sibling directory. */
function serverRoot() {
    const roots = [];
    if (process.env.PLEXICHAT_SERVER_PATH) roots.push(resolve(process.env.PLEXICHAT_SERVER_PATH));
    roots.push(resolve(HERE, '..', '..', '..', 'plexichat'));
    for (const root of roots) {
        if (existsSync(join(root, SERVER_ENTRY))) return root;
    }
    return null;
}

/** The interpreter to run the probe with. */
function pythonFor(root) {
    if (process.env.PLEXICHAT_PYTHON) return process.env.PLEXICHAT_PYTHON;
    const venv = join(root, '.venv', 'bin', 'python');
    if (existsSync(venv)) return venv;
    const windows = join(root, '.venv', 'Scripts', 'python.exe');
    if (existsSync(windows)) return windows;
    return 'python3';
}

const ROOT = serverRoot();
const UNAVAILABLE = ROOT
    ? false
    : 'the cross-engine fuzz needs python and the plexichat server checkout; '
        + 'set PLEXICHAT_SERVER_PATH when the two are not siblings';

/** Run the batch through the server engine under python. */
function serverResults(list) {
    const completed = spawnSync(
        pythonFor(ROOT),
        [PROBE, fileURLToPath(TABLE_URL), ROOT],
        {
            input: JSON.stringify({ formulas: list }),
            encoding: 'utf8',
            timeout: 300000,
            maxBuffer: 64 * 1024 * 1024,
        },
    );
    assert.equal(
        completed.status,
        0,
        'the server probe failed:\n' + (completed.stderr || completed.stdout),
    );
    const results = JSON.parse(completed.stdout).results;
    assert.equal(results.length, list.length, 'the server probe lost a result');
    return results;
}

test('the two engines agree on random formulas', { skip: UNAVAILABLE }, () => {
    const list = formulas().concat(powerFormulas(), contractFormulas());
    const engine = createFormulaEngine();
    const ours = list.map((formula) => {
        try {
            return typed(engine.evaluate(formula, resolver));
        } catch (error) {
            return { kind: 'throw', value: String(error && error.message) };
        }
    });
    const theirs = serverResults(list);

    const divergences = [];
    list.forEach((formula, index) => {
        if (!same(ours[index], theirs[index])) {
            divergences.push(
                `${formula}   client ${describe(ours[index])}   server ${describe(theirs[index])}`,
            );
        }
    });
    assert.equal(
        divergences.length,
        0,
        `${divergences.length} of ${list.length} generated formulas answered differently `
        + '(client vs server):\n  ' + divergences.slice(0, 25).join('\n  ')
        + '\nAdd the agreed answer to the shared case table, or fix the engine that is wrong.',
    );
});
