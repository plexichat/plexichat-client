/**
 * Grammar fuzz: this engine against the server engine, live.
 *
 * The sibling ``formula-cross-engine.test.mjs`` draws random *flat* formulas --
 * one operator or one function call with random operands -- so it never builds
 * a call inside a call, an operator under a function, or a range or array used
 * as a sub-expression. This one generates from a small recursive grammar
 * instead: an expression is a binary operation, a unary operation, a function
 * call, or a leaf (a number, text, a cell, a range, an error, a logical), and
 * either side of an operation may itself be an expression. Depth runs to three,
 * so the seeded stream reaches the shapes the flat fuzz leaves out -- and the
 * ones that surfaced the remaining divergences: a fractional match type or
 * column index (``MATCH(1, 1, 0.5)``, ``VLOOKUP(1, A1:A5, 1.9)``), a
 * multi-cell value in a one-slot position, a fractional ``OFFSET`` offset, and
 * a unary plus wrapped around a reference argument.
 *
 * The stream is seeded, so a failure names the formula and both answers and
 * does not depend on the run order. Numbers are compared with the same libm
 * tolerance the other cross-engine tests use; text, booleans, errors, blanks
 * and arrays of them are compared exactly.
 *
 * Run with: node --test tests/unit/formula-grammar-fuzz.test.mjs
 * Set PLEXICHAT_SERVER_PATH (and PLEXICHAT_PYTHON) when the two repositories
 * are not siblings.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';
import { SERVER } from './formula_server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE_URL = new URL('./data/formula-parity-cases.json', import.meta.url);
const TABLE = JSON.parse(readFileSync(TABLE_URL));
const PROBE = join(HERE, 'cross_engine_probe.py');

// A fixed seed keeps the stream reproducible; the count is small enough that
// the whole comparison runs in a couple of seconds.
const SEED = 20260929;
const ITERATIONS = 2000;

/** A deterministic 32-bit linear congruential generator. */
function makeRng(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

// The leaf and call alphabets. They deliberately mix the families whose
// argument handling the engines have disagreed about: the lookup family (where
// the key slot and the index are read in a fixed order), the aggregates and
// criteria forms, and the range/array shapes.
const NUMBERS = ['0', '1', '2', '-1', '0.5', '1e3', '1/0'];
const TEXTS = ['""', '"a"', '"abc"', '"2"', '"x y"'];
const REFS = ['A1', 'A2', 'A5', 'B1', '$A$1'];
const RANGES = ['A1:A3', 'A1:A5', 'B1:B2', '$A$1:$A$3', 'Sheet1!A1:A3'];
const UNARY_FNS = ['ABS', 'LEN', 'SQRT', 'N', 'T', 'ISNUMBER', 'ISTEXT', 'INT', 'UPPER', 'TRIM', 'VALUE'];
const CALL_FNS = ['SUM', 'AVERAGE', 'MAX', 'MIN', 'PRODUCT', 'COUNT', 'COUNTA', 'EXACT',
    'MOD', 'POWER', 'ROUND', 'LEFT', 'RIGHT', 'FIND', 'CONCATENATE', 'IF', 'AND', 'OR',
    'SUMIF', 'COUNTIF', 'INDEX', 'MATCH', 'OFFSET', 'VLOOKUP', 'CHOOSE'];
const OPERATORS = ['+', '-', '*', '/', '^', '&', '=', '<>', '<', '>', '<=', '>='];

/**
 * Generate a bounded expression from the grammar.
 * @param {() => number} rng - The generator.
 * @param {number} depth - Remaining recursion depth.
 * @returns {string} A formula fragment.
 */
function expression(rng, depth) {
    const pick = (list) => list[Math.floor(rng() * list.length)];
    if (depth <= 0) {
        const roll = rng();
        if (roll < 0.3) return pick(NUMBERS);
        if (roll < 0.45) return pick(TEXTS);
        if (roll < 0.65) return pick(REFS);
        if (roll < 0.8) return pick(RANGES);
        if (roll < 0.9) return 'NA()';
        return pick(['TRUE', 'FALSE']);
    }
    const roll = rng();
    if (roll < 0.3) return `(${expression(rng, depth - 1)}${pick(OPERATORS)}${expression(rng, depth - 1)})`;
    if (roll < 0.38) return `${pick(['-', '+'])}(${expression(rng, depth - 1)})`;
    if (roll < 0.5) return `${pick(UNARY_FNS)}(${expression(rng, depth - 1)})`;
    const arity = 2 + Math.floor(rng() * 2);
    const args = Array.from({ length: arity }, () => expression(rng, depth - 1));
    return `${pick(CALL_FNS)}(${args.join(',')})`;
}

/** The seeded stream of grammar-generated formulas. */
function formulas() {
    const rng = makeRng(SEED);
    const generated = [];
    for (let index = 0; index < ITERATIONS; index += 1) {
        generated.push(expression(rng, 1 + Math.floor(rng() * 3)));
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
    if (Array.isArray(value)) return { kind: 'array', value: value.map(typed) };
    if (typeof value === 'string' && value.startsWith('#')) return { kind: 'error', value };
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

/** Run the batch through the server engine under python. */
function serverResults(list) {
    const completed = spawnSync(
        SERVER.requirePython(),
        [PROBE, fileURLToPath(TABLE_URL), SERVER.requireRoot()],
        {
            input: JSON.stringify({ formulas: list }),
            encoding: 'utf8',
            timeout: 300000,
            maxBuffer: 128 * 1024 * 1024,
        },
    );
    assert.equal(completed.status, 0, SERVER.probeFailure(completed));
    const results = JSON.parse(completed.stdout).results;
    assert.equal(results.length, list.length, 'the server probe lost a result');
    return results;
}

/**
 * The cases in a list the two engines answer differently. A case carries the
 * name it is reported under: a stream names each case by its formula, while the
 * exhaustive sweep below names the exact slot shape it exercises, so a
 * disagreement is legible without working out which argument was probed.
 * @param {{name: string, formula: string}[]} cases - The cases to compare.
 * @returns {string[]} One line per disagreement.
 */
function disagreements(cases) {
    const theirs = serverResults(cases.map(({ formula }) => formula));
    const engine = createFormulaEngine();

    const found = [];
    // Compare as each case is evaluated instead of materialising every
    // client-side answer first: the sweep is tens of thousands of cases, and
    // holding both answer arrays made the peak depend on how many cases exist
    // rather than on the largest single one.
    cases.forEach(({ name, formula }, index) => {
        let ours;
        try {
            ours = typed(engine.evaluate(formula, resolver));
        } catch (error) {
            ours = { kind: 'throw', value: String(error && error.message) };
        }
        if (!same(ours, theirs[index])) {
            const subject = name === formula ? formula : `${name}\n      ${formula}`;
            found.push(
                `${subject}   client ${describe(ours)}   server ${describe(theirs[index])}`,
            );
        }
    });
    return found;
}

/** Fail the test when a stream disagrees, naming up to twenty-five cases. */
function assertAgrees(list, label) {
    const found = disagreements(list.map((formula) => ({ name: formula, formula })));
    assert.equal(
        found.length,
        0,
        `${found.length} of ${list.length} ${label} answered differently (client vs server):\n  `
        + found.slice(0, 25).join('\n  ')
        + '\nFix the engine that is wrong, or add the agreed answer to the shared case table.',
    );
}

test('the two engines agree on grammar-generated formulas', { skip: SERVER.probeSkip }, () => {
    assertAgrees(formulas(), 'grammar-generated formulas');
});

// ── the wide stream ───────────────────────────────────────────────────────
//
// The first stream's alphabet is deliberately narrow. This one draws from the
// families the later audits covered -- date, text, financial, engineering,
// information and statistical -- so a regression in argument ordering, slot
// reading or the time serial is caught the same way. It leaves out the
// functions whose last place is decided by the platform's math library (the
// trigonometric and hyperbolic family, EXP/LN/LOG, ERF, the Bessel and gamma
// helpers, and the distributions built on them): those can differ by one ulp
// between the two engines' libms, and a text result such as UPPER(ATAN2(a, b))
// compares exactly, so a platform difference would read as a disagreement.
// Those functions have their own pinned cases in the shared table.
const WIDE_SEED = 20261001;
const WIDE_ITERATIONS = 2000;

const WIDE_NUMBERS = ['0', '1', '2', '-1', '0.5', '1e3', '1/0', '2024', '12', '31', '100', '-7'];
const WIDE_TEXTS = ['""', '"a"', '"abc"', '"2"', '"x y"', '"2024-01-01"', '"0"', '"%"', '"#"', '"MCMXII"'];
const WIDE_REFS = ['A1', 'A2', 'A5', 'B1', 'B6', '$A$1', 'C1', 'F2', 'H1', 'K3'];
const WIDE_RANGES = ['A1:A3', 'A1:A5', 'B1:B2', '$A$1:$A$3', 'Sheet1!A1:A3', 'C1:C3', 'F1:F3'];
const WIDE_UNARY_FNS = [
    'ABS', 'LEN', 'N', 'T', 'ISNUMBER', 'ISTEXT', 'ISBLANK', 'ISERROR', 'ISNA', 'ISLOGICAL',
    'ISEVEN', 'ISODD', 'TYPE', 'SIGN', 'INT', 'UPPER', 'LOWER', 'TRIM', 'PROPER', 'VALUE',
    'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'DATEVALUE', 'CLEAN', 'CHAR', 'CODE',
    'FACT', 'FACTDOUBLE', 'DEGREES', 'RADIANS', 'NOT',
];
const WIDE_BINARY_FNS = [
    'MOD', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'LEFT', 'RIGHT', 'REPT', 'EXACT', 'DAYS', 'EDATE',
    'EOMONTH', 'WEEKDAY', 'WEEKNUM', 'NETWORKDAYS', 'WORKDAY', 'DATE', 'TIME', 'DELTA', 'GESTEP',
    'COMBIN', 'PERMUT', 'GCD', 'LCM', 'BIN2DEC', 'HEX2DEC', 'DEC2BIN', 'DEC2HEX', 'DEC2OCT',
    'OCT2DEC', 'TEXT', 'FIND', 'SEARCH', 'SUBSTITUTE', 'REPLACE', 'MID', 'IMSUM', 'IMSUB',
    'IMPRODUCT', 'IMDIV', 'BITAND', 'BITOR', 'BITXOR', 'BITLSHIFT', 'BITRSHIFT', 'CONVERT',
    'NUMBERVALUE', 'POWER',
];
const WIDE_CALL_FNS = [
    'SUM', 'AVERAGE', 'MAX', 'MIN', 'PRODUCT', 'COUNT', 'COUNTA', 'SUMPRODUCT',
    'SUMIF', 'COUNTIF', 'COUNTIFS', 'SUMIFS', 'AVERAGEIF', 'AVERAGEIFS',
    'INDEX', 'MATCH', 'OFFSET', 'VLOOKUP', 'HLOOKUP', 'LOOKUP', 'XLOOKUP', 'INDIRECT',
    'IF', 'IFERROR', 'IFNA', 'AND', 'OR', 'CHOOSE', 'SWITCH', 'IFS',
    'MEDIAN', 'MODE', 'LARGE', 'SMALL', 'RANK', 'PERCENTILE', 'PERCENTRANK', 'QUARTILE',
    'STDEV', 'STDEVP', 'VAR', 'VARP', 'AVEDEV', 'DEVSQ', 'HARMEAN', 'STANDARDIZE', 'TRIMMEAN',
    'MAXA', 'MINA', 'AVERAGEA', 'CORREL', 'SLOPE', 'INTERCEPT', 'FORECAST', 'RSQ', 'STEYX',
    'FREQUENCY', 'MULTINOMIAL', 'COMBINA',
    'NPV', 'PMT', 'FV', 'PV', 'IRR', 'MIRR', 'NPER', 'RATE', 'SLN', 'SYD', 'PPMT', 'IPMT',
    'DB', 'XNPV', 'IMREAL', 'IMAGINARY', 'IMABS', 'COMPLEX', 'PI',
    'CONCAT', 'CONCATENATE',
];
const WIDE_OPERATORS = ['+', '-', '*', '/', '^', '&', '=', '<>', '<', '>', '<=', '>='];

/** Generate a bounded expression from the wide grammar. */
function wideExpression(rng, depth) {
    const pick = (list) => list[Math.floor(rng() * list.length)];
    if (depth <= 0) {
        const roll = rng();
        if (roll < 0.3) return pick(WIDE_NUMBERS);
        if (roll < 0.45) return pick(WIDE_TEXTS);
        if (roll < 0.65) return pick(WIDE_REFS);
        if (roll < 0.8) return pick(WIDE_RANGES);
        if (roll < 0.9) return 'NA()';
        return pick(['TRUE', 'FALSE']);
    }
    const roll = rng();
    if (roll < 0.3) return `(${wideExpression(rng, depth - 1)}${pick(WIDE_OPERATORS)}${wideExpression(rng, depth - 1)})`;
    if (roll < 0.38) return `${pick(['-', '+'])}(${wideExpression(rng, depth - 1)})`;
    if (roll < 0.5) return `${pick(WIDE_UNARY_FNS)}(${wideExpression(rng, depth - 1)})`;
    if (roll < 0.6) return `${pick(WIDE_BINARY_FNS)}(${wideExpression(rng, depth - 1)},${wideExpression(rng, depth - 1)})`;
    const arity = 2 + Math.floor(rng() * 2);
    const args = Array.from({ length: arity }, () => wideExpression(rng, depth - 1));
    return `${pick(WIDE_CALL_FNS)}(${args.join(',')})`;
}

/** The seeded stream of wide-grammar formulas. */
function wideFormulas() {
    const rng = makeRng(WIDE_SEED);
    const generated = [];
    for (let index = 0; index < WIDE_ITERATIONS; index += 1) {
        generated.push(wideExpression(rng, 1 + Math.floor(rng() * 3)));
    }
    return generated;
}

test('the two engines agree on wide grammar-generated formulas', { skip: SERVER.probeSkip }, () => {
    assertAgrees(wideFormulas(), 'wide grammar-generated formulas');
});

// ── the reference stream ──────────────────────────────────────────────────
//
// Both streams above draw a reference from a fixed list of addresses. This one
// draws from *reference-producing calls* -- OFFSET, INDEX and INDIRECT -- so a
// call that yields a reference turns up where a function reads a range: as the
// whole argument, as one slot of several, nested in both positions of a binary
// expression, and inside another reference producer. Those are the shapes whose
// evaluation order and slot reading the engines have disagreed about before.
//
// An array constant (``{1,2}``) is a leaf here too. Neither engine implements
// one -- both answer ``#VALUE!`` for every form, including inside a producer --
// so the stream pins that shared rejection instead of a fix, and would catch a
// future divergence if only one engine learned to read one.
const REF_SEED = 20261002;
const REF_ITERATIONS = 2000;

const REF_PRODUCER_FNS = ['OFFSET', 'INDEX', 'INDIRECT'];
const REF_PRODUCERS = [
    'OFFSET(A1,0,0)', 'OFFSET(A1,1,1)', 'OFFSET(A1,0,0,2,2)', 'OFFSET(A1,0,0,2,1)',
    'INDEX(A1:C3,2,2)', 'INDEX(A1:C3,0,2)', 'INDEX(A1:C3,2,0)',
    'INDIRECT("A2")', 'INDIRECT("C1:C3")', 'INDIRECT("A1:A5")',
];
const REF_LEAVES = [
    ...WIDE_NUMBERS, ...WIDE_TEXTS, ...WIDE_REFS, ...WIDE_RANGES, ...REF_PRODUCERS,
    '{1,2}', '{1;2;3}', '{"x","y"}',
];
const REF_SLOT_FNS = [
    'SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT',
    'MATCH', 'VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'LOOKUP', 'INDEX', 'OFFSET', 'CHOOSE',
    'SUMIF', 'COUNTIF', 'SUMIFS', 'COUNTIFS', 'AND', 'OR', 'IF', 'EXACT', 'N',
    'WORKDAY', 'NETWORKDAYS', 'EDATE', 'EOMONTH', 'STDEV', 'VAR', 'MEDIAN',
];

/** Generate a bounded expression from the reference grammar. */
function refExpression(rng, depth) {
    const pick = (list) => list[Math.floor(rng() * list.length)];
    if (depth <= 0) return pick(REF_LEAVES);
    const roll = rng();
    if (roll < 0.3) {
        return `(${refExpression(rng, depth - 1)}${pick(WIDE_OPERATORS)}${refExpression(rng, depth - 1)})`;
    }
    if (roll < 0.4) return `${pick(['-', '+'])}(${refExpression(rng, depth - 1)})`;
    if (roll < 0.6) return `${pick(REF_PRODUCER_FNS)}(${refExpression(rng, depth - 1)})`;
    const arity = 1 + Math.floor(rng() * 3);
    const args = Array.from({ length: arity }, () => refExpression(rng, depth - 1));
    return `${pick(REF_SLOT_FNS)}(${args.join(',')})`;
}

/** The seeded stream of reference-slot formulas. */
function refFormulas() {
    const rng = makeRng(REF_SEED);
    const generated = [];
    for (let index = 0; index < REF_ITERATIONS; index += 1) {
        generated.push(refExpression(rng, 1 + Math.floor(rng() * 3)));
    }
    return generated;
}

test('the two engines agree on reference-producing nested calls', { skip: SERVER.probeSkip }, () => {
    assertAgrees(refFormulas(), 'reference-producing nested calls');
});

// ── the exhaustive reference-slot sweep ───────────────────────────────────
//
// The three streams above *sample* the shapes they draw from: a producer lands
// in a particular slot only when the generator happens to put it there, so a
// divergence that only shows at one position of one function can be absent from
// a whole stream, and drawn again different the next time the alphabet changes.
// This sweep walks the cross product instead -- every slot function, at every
// arity the streams draw (one to three), with every producer in every slot and
// then in all of them at once -- and names each case by the shape it exercises:
// ``MATCH slot 2 of 3 reads INDEX(A1:C3,0,2)``, not a formula a reader has to
// take apart. A disagreement therefore says which argument was read wrongly.
//
// The filler in the untouched slots is ``1``: a scalar, so a function that
// reads a range from its producer slot has a well-formed value everywhere else
// and cannot fail before it reaches the producer.
const SWEEP_ARITIES = [1, 2, 3];
const SWEEP_FILLER = '1';

/** Ordered pairs of distinct producers, for the two-producer shapes. */
function producerPairs() {
    const pairs = [];
    for (const first of REF_PRODUCERS) {
        for (const second of REF_PRODUCERS) {
            if (first !== second) pairs.push([first, second]);
        }
    }
    return pairs;
}

const PRODUCER_PAIRS = producerPairs();

/**
 * The exhaustive cross product of slot functions, arities, slots and producers:
 * one producer in one slot, one producer in every slot, and a *pair* of distinct
 * producers in two slots. The two-producer shapes are what the seeded streams
 * almost never build, and they are where a function that reads its slots in a
 * fixed order and returns the first error it meets can disagree with one that
 * reads them in argument order.
 * @returns {{name: string, formula: string}[]} The named sweep cases.
 */
function sweepCases() {
    const cases = [];
    for (const fn of REF_SLOT_FNS) {
        for (const arity of SWEEP_ARITIES) {
            for (const producer of REF_PRODUCERS) {
                for (let slot = 0; slot < arity; slot += 1) {
                    const args = Array.from(
                        { length: arity },
                        (_, index) => (index === slot ? producer : SWEEP_FILLER),
                    );
                    cases.push({
                        name: `${fn} slot ${slot + 1} of ${arity} reads ${producer}`,
                        formula: `${fn}(${args.join(',')})`,
                    });
                }
                const all = Array.from({ length: arity }, () => producer);
                cases.push({
                    name: `${fn} all ${arity} slot(s) read ${producer}`,
                    formula: `${fn}(${all.join(',')})`,
                });
            }
            if (arity < 2) continue;
            for (const [first, second] of PRODUCER_PAIRS) {
                for (let left = 0; left < arity; left += 1) {
                    for (let right = left + 1; right < arity; right += 1) {
                        const args = Array.from({ length: arity }, (_, index) => {
                            if (index === left) return first;
                            if (index === right) return second;
                            return SWEEP_FILLER;
                        });
                        cases.push({
                            name: `${fn} slot ${left + 1} reads ${first} while slot ${right + 1} reads ${second}`,
                            formula: `${fn}(${args.join(',')})`,
                        });
                    }
                }
            }
        }
    }
    return cases;
}

test('the two engines agree on every producer in every argument slot', { skip: SERVER.probeSkip }, () => {
    const cases = sweepCases();
    const found = disagreements(cases);
    assert.equal(
        found.length,
        0,
        `${found.length} of ${cases.length} producer-in-slot shapes answered differently `
        + '(client vs server):\n  '
        + found.slice(0, 25).join('\n  ')
        + '\nFix the engine that is wrong, or add the agreed answer to the shared case table.',
    );
});
