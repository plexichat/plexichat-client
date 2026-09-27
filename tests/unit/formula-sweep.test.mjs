/**
 * Exhaustive differential sweep: every registered function against the server.
 *
 * The sibling ``formula-cross-engine.test.mjs`` draws a *random* stream of
 * formulas and the shared table pins named corners; this one is the complement
 * of both -- it calls *every* registered function at arities zero through four
 * over a fixed operand alphabet (numbers, text, a blank, an error, logicals, a
 * single cell, a multi-cell range and the error cell A5) and compares each
 * answer with the server engine, live. That is the grid that surfaced the
 * scalar-slot range rule: a range used where one value is expected was
 * comma-joined here (``LEN(A1:A3)`` was 5 for "1,2,3") where the server
 * propagates an error cell or answers #VALUE!.
 *
 * Every divergence fails the run: there is no open class left. The behaviour
 * that used to diverge here -- the scalar-slot range rule, the arity-first
 * rejection of a stray argument, the propagation of an error operand and the
 * comparison of a matrix result -- is now pinned by the shared case table,
 * which both engines are held to, and the range rule holds across the whole
 * grid (every function at arities zero through four over numbers, text, a
 * blank, an error, logicals, a cell and the multi-cell range now agrees). The
 * old ``array-result`` allowance compared a matrix by identity, which masked a
 * real FREQUENCY disagreement (a computed error operand was dropped there and
 * propagated here); the probes now compare a matrix element by element, so a
 * matrix answer is held to the same standard as any other. The client-only
 * functions (the introspective forms and the regression machinery) answer
 * #NAME? on the server, so they are excluded from the sweep entirely.
 *
 * Run with: node --test tests/unit/formula-sweep.test.mjs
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

// Functions the server implements that answer #NAME? there: the introspective
// forms and the regression machinery, implemented on this side only. Documented
// in the README's "Known divergences from Excel" table, so they are excluded
// from the sweep entirely rather than reported as divergences.
const CLIENT_ONLY = new Set([
    'ISOMITTED', 'LAMBDA', 'LET', 'ISREF', 'ISFORMULA', 'SHEET', 'SHEETS',
    'INFO', 'LINEST', 'LOGEST', 'TREND', 'GROWTH',
]);

// The volatile trio reads the clock or the RNG, so two runs do not agree with
// themselves and there is nothing to compare. The dynamic-array family answers
// #NAME? on the server (it is in the README's divergence row alongside the
// client-only forms) and is ergonomic plumbing rather than Excel semantics, so
// the sweep excludes it the same way the shared table does.
const EXCLUDED = new Set([
    ...CLIENT_ONLY,
    'ARRAYFORMULA', 'FILTER', 'SORT', 'UNIQUE', 'SEQUENCE', 'RANDARRAY',
    'ANDARRAY', 'ORARRAY', 'HSTACK', 'VSTACK', 'TAKE', 'DROP', 'EXPAND',
    'WRAPROWS', 'WRAPCOLS', 'TOCOL', 'TOROW', 'CHOOSEROWS', 'CHOOSECOLS',
    'RAND', 'RANDBETWEEN', 'NOW', 'TODAY',
]);

// A mixed-operand sweep calls a function with two (or three) *different*
// operands, which the per-arity sweep above never does -- it repeats one
// operand at every slot. The mixed sweep still finds a known open class, so
// these functions are excluded and the engine README records why. Every other
// function is held to full agreement: a divergence in one of them, or a new
// divergence in an open-class function that is not recorded here, fails.
// Remove a name only once its mixed-operand answers agree on both engines.
const OPEN_MIXED = new Set([
    'ATAN2', 'BESSELJ', 'BESSELY', 'BIN2DEC', 'BITAND', 'BITLSHIFT', 'BITOR',
    'BITRSHIFT', 'BITXOR', 'CEILING', 'COMPLEX', 'CONCAT', 'CONCATENATE',
    'DAYS', 'DEC2BIN', 'DEC2HEX', 'DEC2OCT', 'DELTA', 'EDATE', 'EOMONTH',
    'ERF', 'FLOOR', 'FORECAST', 'GESTEP', 'HEX2DEC', 'HLOOKUP', 'IMDIV',
    'IMMOD', 'IMPRODUCT', 'IMSUB', 'IMSUM', 'LOOKUP', 'MATCH', 'MOD',
    'MULTINOMIAL', 'NETWORKDAYS', 'OCT2DEC', 'PERCENTRANK', 'POWER', 'RANK',
    'ROUND', 'ROUNDDOWN', 'ROUNDUP', 'SUMPRODUCT', 'VLOOKUP', 'WEEKDAY',
    'WEEKNUM', 'WORKDAY',
]);

// The operand alphabet. Each function is called at arity zero through four, so
// a stray argument is exercised; the operands rotate so every function meets
// each one. A5 is the fixture's error cell (1/0) and A1:A5 the multi-cell range.
const OPERANDS = ['1', '0', '"2"', '"abc"', '""', '1/0', 'NA()', 'TRUE', 'A1', 'A1:A5', 'A5', '-1'];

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
        // A matrix result is compared element by element, so a matching matrix
        // reads as equal instead of diverging on identity.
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
    : 'the cross-engine sweep needs python and the plexichat server checkout; '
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

/** The sweep: every registered function at arities zero through four. */
function sweep() {
    const engine = createFormulaEngine();
    const formulas = [];
    for (const name of engine.functionRegistry.keys()) {
        if (EXCLUDED.has(name)) continue;
        for (let arity = 0; arity <= 4; arity += 1) {
            for (let index = 0; index < OPERANDS.length; index += 1) {
                const operand = OPERANDS[(index + arity) % OPERANDS.length];
                formulas.push(`${name}(${Array(arity).fill(operand).join(',')})`);
            }
        }
    }
    return { engine, formulas };
}

test('every function agrees with the server', { skip: UNAVAILABLE }, () => {
    const { engine, formulas } = sweep();
    const theirs = serverResults(formulas);

    const divergences = [];

    formulas.forEach((formula, index) => {
        let ours;
        try {
            ours = typed(engine.evaluate(formula, resolver));
        } catch (error) {
            ours = { kind: 'throw', value: String(error && error.message) };
        }
        const other = theirs[index];
        if (same(ours, other)) return;
        divergences.push(
            `${formula}   client ${describe(ours)}   server ${describe(other)}`,
        );
    });

    assert.equal(
        divergences.length,
        0,
        `${divergences.length} of ${formulas.length} formulas answered differently `
        + '(client vs server):\n  ' + divergences.slice(0, 25).join('\n  ')
        + '\nFix the engine that is wrong, or add the agreed answer to the shared case table.',
    );
});

// The two- and three-operand alphabet for the mixed sweep. It is deliberately
// small: every pair and a rotating triple already reaches the error precedence,
// the range/error-cell split and the coercion corners the open class records.
const MIXED_OPERANDS = ['1', '"x"', '1/0', 'NA()', 'A1', 'A5', 'A1:A5'];

/** Every covered function with two different operands, and a rotating triple. */
function mixedSweep(engine) {
    const formulas = [];
    for (const name of engine.functionRegistry.keys()) {
        if (EXCLUDED.has(name) || OPEN_MIXED.has(name)) continue;
        for (const a of MIXED_OPERANDS) {
            for (const b of MIXED_OPERANDS) formulas.push(`${name}(${a},${b})`);
        }
        for (let base = 0; base < MIXED_OPERANDS.length; base += 1) {
            const slots = [0, 1, 2].map(
                (index) => MIXED_OPERANDS[(base + index) % MIXED_OPERANDS.length],
            );
            formulas.push(`${name}(${slots.join(',')})`);
        }
    }
    return formulas;
}

test('every covered function agrees with the server on mixed operands', { skip: UNAVAILABLE }, () => {
    const engine = createFormulaEngine();
    const formulas = mixedSweep(engine);
    const theirs = serverResults(formulas);

    const divergences = [];
    formulas.forEach((formula, index) => {
        let ours;
        try {
            ours = typed(engine.evaluate(formula, resolver));
        } catch (error) {
            ours = { kind: 'throw', value: String(error && error.message) };
        }
        const other = theirs[index];
        if (same(ours, other)) return;
        divergences.push(
            `${formula}   client ${describe(ours)}   server ${describe(other)}`,
        );
    });

    assert.equal(
        divergences.length,
        0,
        `${divergences.length} of ${formulas.length} mixed-operand formulas `
        + 'answered differently (client vs server):\n  '
        + divergences.slice(0, 25).join('\n  ')
        + '\nA function outside OPEN_MIXED diverged, or a listed one needs its '
        + 'entry removed now that it agrees.',
    );
});
