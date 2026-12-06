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
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';
import { SERVER } from './formula_server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE_URL = new URL('./data/formula-parity-cases.json', import.meta.url);
const TABLE = JSON.parse(readFileSync(TABLE_URL));
const PROBE = join(HERE, 'cross_engine_probe.py');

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
// operand at every slot. It used to find an open class (a coercion in an
// earlier slot beating an error cell in a later range); both engines now read
// each argument as its own slot, so there is no class left and every covered
// function is held to full agreement. The set is kept so a future allowance
// has an obvious home, but it is empty -- a divergence in any covered
// function fails the run.
const OPEN_MIXED = new Set([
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

// Formulas per server round trip. Small enough that a batch and its answers are
// short-lived, large enough that python's startup is not paid per formula.
const CHUNK_SIZE = 4000;

/**
 * Run a formula stream past both engines in bounded slices.
 *
 * Returns how many formulas were compared and the divergences found. Only the
 * current slice is alive at any moment, so an exhaustive sweep costs a few MB
 * instead of holding every formula and every server answer at once.
 */
function compareWithServer(engine, formulas) {
    const divergences = [];
    let total = 0;
    let chunk = [];

    const flush = () => {
        if (chunk.length === 0) return;
        const theirs = serverResults(chunk);
        chunk.forEach((formula, index) => {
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
        total += chunk.length;
        chunk = [];
    };

    for (const formula of formulas) {
        chunk.push(formula);
        if (chunk.length >= CHUNK_SIZE) flush();
    }
    flush();
    return { total, divergences };
}

/**
 * The sweep: every registered function at arities zero through four.
 *
 * Yields instead of returning an array because the four-operand battery below
 * is 625 formulas per function; materialising every grid at once was the
 * second-largest per-file heap in the unit suite.
 */
function* sweepFormulas(engine) {
    for (const name of engine.functionRegistry.keys()) {
        if (EXCLUDED.has(name)) continue;
        for (let arity = 0; arity <= 4; arity += 1) {
            for (let index = 0; index < OPERANDS.length; index += 1) {
                const operand = OPERANDS[(index + arity) % OPERANDS.length];
                yield `${name}(${Array(arity).fill(operand).join(',')})`;
            }
        }
    }
}

test('every function agrees with the server', { skip: SERVER.probeSkip }, () => {
    const engine = createFormulaEngine();
    const { total, divergences } = compareWithServer(engine, sweepFormulas(engine));

    assert.equal(
        divergences.length,
        0,
        `${divergences.length} of ${total} formulas answered differently `
        + '(client vs server):\n  ' + divergences.slice(0, 25).join('\n  ')
        + '\nFix the engine that is wrong, or add the agreed answer to the shared case table.',
    );
});

// The two- and three-operand alphabet for the mixed sweep. It is deliberately
// small: every pair and a rotating triple already reaches the error precedence,
// the range/error-cell split and the coercion corners the open class records.
// Negative integers and fractions are included because the single-operand
// sweep only ever repeats *one* operand in every slot: a function with an
// index/count argument is exercised at e.g. LEFT(-1,-1), which never pairs a
// positive index with a negative count. Mixing the two is the shape that
// surfaced SUBSTITUTE's missing instance_num truncation, so a future
// regression in the negative-argument class is caught here rather than on
// screen.
const MIXED_OPERANDS = ['1', '"x"', '1/0', 'NA()', 'A1', 'A5', 'A1:A5', '-1', '-0.5'];

/** Every covered function with two different operands, and a rotating triple. */
function* mixedFormulas(engine) {
    for (const name of engine.functionRegistry.keys()) {
        if (EXCLUDED.has(name) || OPEN_MIXED.has(name)) continue;
        for (const a of MIXED_OPERANDS) {
            for (const b of MIXED_OPERANDS) yield `${name}(${a},${b})`;
        }
        for (let base = 0; base < MIXED_OPERANDS.length; base += 1) {
            const slots = [0, 1, 2].map(
                (index) => MIXED_OPERANDS[(base + index) % MIXED_OPERANDS.length],
            );
            yield `${name}(${slots.join(',')})`;
        }
    }
}test('every covered function agrees with the server on mixed operands', { skip: SERVER.probeSkip }, () => {
    const engine = createFormulaEngine();
    const { total, divergences } = compareWithServer(engine, mixedFormulas(engine));

    assert.equal(
        divergences.length,
        0,
        `${divergences.length} of ${total} mixed-operand formulas `
        + 'answered differently (client vs server):\n  '
        + divergences.slice(0, 25).join('\n  ')
        + '\nA function outside OPEN_MIXED diverged, or a listed one needs its '
        + 'entry removed now that it agrees.',
    );
});

// The four-operand battery. The two- and three-operand sweeps above pair
// *different* operands in the first three slots, but the only arity-4 calls the
// single-operand sweep makes repeat one operand in every slot. A function with
// a fourth argument therefore never met a mixed shape, and that blind spot hid
// two regressions: an XLOOKUP range `if_not_found` returned as a matrix where
// the server reads the scalar slot and answers #VALUE!, and DB(0, ...) answering
// 0 where a zero cost is #NUM!. The alphabet keeps a zero, a negative, a
// fraction, a multi-cell range and an error, which are the shapes those bugs
// turned on. A1:A3 is used rather than A1:A5 because A5 is the fixture's error
// cell: a range carrying an error propagates it on both engines, which would
// hide the range-shape rule the fallback bug was about.
const MIXED4_OPERANDS = ['0', '-1', '0.5', 'A1:A3', '1/0'];

/** Every covered function called with four different operands. */
function* quadFormulas(engine) {
    for (const name of engine.functionRegistry.keys()) {
        if (EXCLUDED.has(name) || OPEN_MIXED.has(name)) continue;
        for (const a of MIXED4_OPERANDS) {
            for (const b of MIXED4_OPERANDS) {
                for (const c of MIXED4_OPERANDS) {
                    for (const d of MIXED4_OPERANDS) {
                        yield `${name}(${a},${b},${c},${d})`;
                    }
                }
            }
        }
    }
}test('every covered function agrees with the server on four mixed operands', { skip: SERVER.probeSkip }, () => {
    const engine = createFormulaEngine();
    const { total, divergences } = compareWithServer(engine, quadFormulas(engine));

    assert.equal(
        divergences.length,
        0,
        `${divergences.length} of ${total} four-operand formulas `
        + 'answered differently (client vs server):\n  '
        + divergences.slice(0, 25).join('\n  ')
        + '\nFix the engine that is wrong, or add the agreed answer to the shared case table.',
    );
});
