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
 * Every divergence must fall under one of the *documented, still-open* classes
 * below; anything else fails, so a new disagreement cannot slip in unnoticed
 * while the open ones stay visible. The fixed scalar-slot behaviour is pinned
 * separately by the shared case table, which both engines are held to. The
 * client-only functions (the introspective forms and the regression machinery)
 * answer #NAME? on the server, so they are excluded from the sweep entirely:
 *
 * - ``range-arg``: a multi-cell range -- not fully pinned; the two engines
 *   order their argument checks differently around a range.
 * - ``error-operand``: an error written into the formula or read from the
 *   error cell A5 -- the arity check and error propagation are ordered
 *   differently on the two sides.
 * - ``array-result``: a function that answers a matrix (FREQUENCY); the probes
 *   compare a matrix by identity, so the two can never read as equal.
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
// a matrix the two probes cannot compare by identity; the sweep excludes it the
// same way the shared table does, and the array family is ergonomic plumbing
// rather than Excel semantics.
const EXCLUDED = new Set([
    ...CLIENT_ONLY,
    'ARRAYFORMULA', 'FILTER', 'SORT', 'UNIQUE', 'SEQUENCE', 'RANDARRAY',
    'ANDARRAY', 'ORARRAY', 'HSTACK', 'VSTACK', 'TAKE', 'DROP', 'EXPAND',
    'WRAPROWS', 'WRAPCOLS', 'TOCOL', 'TOROW', 'CHOOSEROWS', 'CHOOSECOLS',
    'RAND', 'RANDBETWEEN', 'NOW', 'TODAY',
]);

// The operand alphabet. Each function is called at arity zero through four, so
// a stray argument is exercised; the operands rotate so every function meets
// each one. A5 is the fixture's error cell (1/0) and A1:A5 the multi-cell range.
const OPERANDS = ['1', '0', '"2"', '"abc"', '""', '1/0', 'NA()', 'TRUE', 'A1', 'A1:A5', 'A5', '-1'];

// One row is a documented still-open class. The predicate names the rule, so a
// failure can say *why* an answer was excused and a divergence outside every
// rule fails the test.
const OPEN_RULES = [
    {
        id: 'array-result',
        matches: ({ ours, theirs }) => Array.isArray(ours.value) || Array.isArray(theirs.value),
    },
    {
        id: 'range-arg',
        // A multi-cell range (``A1:A5``): the two engines order their argument
        // checks differently around a range.
        matches: ({ formula }) => /\d+:[A-Z]+\d+/.test(formula),
    },
    {
        id: 'error-operand',
        // An error written into the formula, or the error cell A5.
        matches: ({ formula }) => /1\/0|NA\(\)|\bA5\b/.test(formula),
    },
];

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

test('every function agrees with the server outside the documented open classes', { skip: UNAVAILABLE }, () => {
    const { engine, formulas } = sweep();
    const theirs = serverResults(formulas);

    const excused = new Map();
    const uncovered = [];
    let divergences = 0;

    formulas.forEach((formula, index) => {
        let ours;
        try {
            ours = typed(engine.evaluate(formula, resolver));
        } catch (error) {
            ours = { kind: 'throw', value: String(error && error.message) };
        }
        const other = theirs[index];
        if (same(ours, other)) return;
        divergences += 1;

        const row = { formula, ours, theirs: other };
        const rule = OPEN_RULES.find((candidate) => candidate.matches(row));
        if (rule) {
            excused.set(rule.id, (excused.get(rule.id) || 0) + 1);
        } else {
            uncovered.push(
                `${formula}   client ${describe(ours)}   server ${describe(other)}`,
            );
        }
    });

    assert.equal(
        uncovered.length,
        0,
        `${uncovered.length} of ${divergences} divergences are outside every documented `
        + 'open class (fix the engine that is wrong, or add the class to OPEN_RULES '
        + 'and the READMEs):\n  ' + uncovered.slice(0, 25).join('\n  '),
    );
    // Keep the open surface visible in the run output without pinning its size.
    for (const { id } of OPEN_RULES) {
        if (excused.has(id)) process.stderr.write(`  ${id}: ${excused.get(id)}\n`);
    }
});
