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
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE_URL = new URL('./data/formula-parity-cases.json', import.meta.url);
const TABLE = JSON.parse(readFileSync(TABLE_URL));
const PROBE = join(HERE, 'cross_engine_probe.py');
const SERVER_ENTRY = join('src', 'core', 'suite', 'sum', 'formulas.py');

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
    : 'the grammar fuzz needs python and the plexichat server checkout; '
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
            maxBuffer: 128 * 1024 * 1024,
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

test('the two engines agree on grammar-generated formulas', { skip: UNAVAILABLE }, () => {
    const list = formulas();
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
        `${divergences.length} of ${list.length} grammar-generated formulas answered differently `
        + '(client vs server):\n  ' + divergences.slice(0, 25).join('\n  ')
        + '\nFix the engine that is wrong, or add the agreed answer to the shared case table.',
    );
});
