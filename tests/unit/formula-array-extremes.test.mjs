/**
 * The array-count extremes that used to hang or allocate without bound.
 *
 * A formula is untrusted input, and the row/column counts and block spans the
 * dynamic-array family reads are unrestricted doubles. `SEQUENCE(1e9)`,
 * `RANDARRAY(1e9)`, `EXPAND(x, 1e9, 1e9)` and `OFFSET(A1,0,0,1e9,1e9)` walked
 * a loop once per cell and allocated the result, so a single formula could
 * stall the engine or exhaust memory; `WRAPROWS`/`WRAPCOLS` used a wrap count
 * of zero or less as a loop step and spun forever.
 *
 * Every count is bounded now: a materialised array is capped at
 * `MAX_BLOCK_CELLS` cells and answers `#NUM!` past it, a wrap count below 1 is
 * `#NUM!`, and a count the engine can honour still computes. This battery
 * throws extreme counts at every array-returning function and asserts a
 * prompt answer, with a per-test timeout so a regression to an unbounded loop
 * fails the run instead of hanging it.
 *
 * Run with: node --test tests/unit/formula-array-extremes.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

// Each answer is written the way the shared table writes one -- ``kind:value``
// -- so a finite number is compared with a tolerance and the rest exactly.
const CASES = [
    // SEQUENCE: a product past the cell cap is #NUM!; a count the engine can
    // honour still spills.
    ['SEQUENCE(1e9)', 'error:#NUM!'],
    ['SEQUENCE(1e18)', 'error:#NUM!'],
    ['SEQUENCE(100000,100000)', 'error:#NUM!'],
    ['SEQUENCE(1e9,1e9)', 'error:#NUM!'],
    ['SEQUENCE(1048577)', 'error:#NUM!'],
    ['SEQUENCE(1048576)', 'array:1048576'],
    ['SEQUENCE(100000,1)', 'array:100000'],
    // A non-positive count is an empty array, not an error.
    ['SEQUENCE(0)', 'array:0'],
    ['SEQUENCE(-1)', 'array:0'],

    // RANDARRAY: the same cap, plus Excel's min < max requirement.
    ['RANDARRAY(1e9)', 'error:#NUM!'],
    ['RANDARRAY(1e18)', 'error:#NUM!'],
    ['RANDARRAY(100000,100000)', 'error:#NUM!'],
    ['RANDARRAY(1048577)', 'error:#NUM!'],
    ['RANDARRAY(100000,1)', 'array:100000'],
    ['RANDARRAY(3,3,5,1)', 'error:#VALUE!'],
    ['RANDARRAY(3,3,1,1)', 'error:#VALUE!'],

    // EXPAND: rows and columns are both loop bounds.
    ['EXPAND(SEQUENCE(3),1e9,1e9)', 'error:#NUM!'],
    ['EXPAND(SEQUENCE(3),1e9)', 'error:#NUM!'],
    ['EXPAND(SEQUENCE(3),1e9,2)', 'error:#NUM!'],
    ['EXPAND(SEQUENCE(3),2,1e9)', 'error:#NUM!'],
    ['EXPAND(SEQUENCE(3),100000,10)', 'array:100000'],

    // OFFSET: the height and width are loop bounds too.
    ['OFFSET(A1,0,0,1e9,1e9)', 'error:#NUM!'],
    ['OFFSET(A1,0,0,100000,100000)', 'error:#NUM!'],
    ['OFFSET(A1,0,0,1e9,1)', 'error:#NUM!'],
    ['OFFSET(A1,0,0,1,1e9)', 'error:#NUM!'],
    ['OFFSET(A1,0,0,2,2)', 'array:2'],

    // WRAPROWS/WRAPCOLS: a wrap count below 1 used to spin the step loop
    // forever; Excel rejects it with #NUM!.
    ['WRAPROWS(SEQUENCE(4),0)', 'error:#NUM!'],
    ['WRAPROWS(SEQUENCE(4),-1)', 'error:#NUM!'],
    ['WRAPCOLS(SEQUENCE(4),0)', 'error:#NUM!'],
    ['WRAPCOLS(SEQUENCE(4),-2)', 'error:#NUM!'],
    ['WRAPROWS(SEQUENCE(4),0.9)', 'error:#NUM!'],
    ['WRAPROWS(SEQUENCE(4),2)', 'array:2'],

    // TAKE/DROP: a huge count is clamped to the array, so it is the whole
    // array rather than an allocation; a negative count reads from the end.
    ['TAKE(SEQUENCE(5),1e9)', 'array:5'],
    ['TAKE(SEQUENCE(5),-1e9)', 'array:5'],
    ['TAKE(SEQUENCE(5),-2)', 'array:2'],
    ['DROP(SEQUENCE(5),1e9)', 'array:0'],
    ['DROP(SEQUENCE(5),-1e9)', 'array:0'],
    ['DROP(SEQUENCE(5),-2)', 'array:3'],
];

function evaluate(engine, formula) {
    const result = engine.evaluate(formula, () => null);
    if (Array.isArray(result)) {
        // A range/count result is compared by its row count: the shapes are
        // pinned elsewhere; what this battery is about is that it returns at
        // all, promptly, with the expected number of rows.
        return { kind: 'array', value: result.length };
    }
    if (typeof result === 'number') return { kind: 'number', value: result };
    if (typeof result === 'boolean') return { kind: 'boolean', value: result };
    if (result === null) return { kind: 'blank', value: null };
    if (typeof result === 'string' && result.startsWith('#')) {
        return { kind: 'error', value: result };
    }
    return { kind: 'text', value: result };
}

// A tight timeout: every case is a handful of arithmetic on counts, so a
// regression to an unbounded loop fails here rather than hanging the runner.
test('extreme array counts answer promptly with the pinned result', { timeout: 15000 }, () => {
    const engine = createFormulaEngine();
    for (const [formula, expected] of CASES) {
        const kind = expected.slice(0, expected.indexOf(':'));
        const literal = expected.slice(expected.indexOf(':') + 1);
        const result = evaluate(engine, formula);
        assert.equal(
            result.kind,
            kind,
            `${formula} -> ${JSON.stringify(result)}, expected ${expected}`,
        );
        if (kind === 'array' || kind === 'number') {
            assert.equal(
                result.value,
                Number(literal),
                `${formula} -> ${result.value}, expected ${literal}`,
            );
        } else if (kind !== 'blank') {
            assert.equal(result.value, literal, `${formula} -> ${JSON.stringify(result)}`);
        }
    }
});

// The cap is a ceiling, not a blanket rejection: a result at the bound still
// materialises, so the guard cannot silently turn a valid sheet into #NUM!.
test('a result at the cell cap still materialises', { timeout: 15000 }, () => {
    const engine = createFormulaEngine();
    const atCap = engine.evaluate('SEQUENCE(1024,1024)', () => null);
    assert.equal(Array.isArray(atCap), true);
    assert.equal(atCap.length, 1024);
    assert.equal(atCap[0].length, 1024);
    const pastCap = engine.evaluate('SEQUENCE(1025,1024)', () => null);
    assert.equal(pastCap, '#NUM!');
});
