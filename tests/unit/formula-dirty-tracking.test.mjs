/**
 * Focused regression tests for dirty-tracked incremental recalculation.
 *
 * Before: every remote edit recomputed every formula in the affected graph,
 * even when the referenced cells still held the same values (duplicate/echo
 * deltas, or an upstream formula whose result did not change).
 * After: a per-formula input snapshot skips recomputation when neither the
 * referenced values nor the formula text changed.
 *
 * Run with: node --test tests/unit/formula-dirty-tracking.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ClientFormulaRuntime } from '../../src/js/suite/apps/plexisum/client-formulas.js';

function cellsFrom(obj) {
    const cells = new Map();
    for (const [key, value] of Object.entries(obj)) cells.set(key, value);
    return cells;
}

function countingEvaluator(runtime) {
    const evaluate = runtime.engine.evaluate.bind(runtime.engine);
    const calls = [];
    runtime.engine.evaluate = (...args) => {
        // Only top-level calls are real recomputations; reading a formula
        // cell inside another formula is a nested evaluate() with options.
        if (args[2] === undefined) calls.push(args[0]);
        return evaluate(...args);
    };
    return calls;
}

test('an unchanged edit skips all dependent recomputation', () => {
    const cells = cellsFrom({
        '0:0': { value_type: 'number', value: 2 },
        '0:1': { value_type: 'formula', formula: 'A1*2', value: null },
        '0:2': { value_type: 'formula', formula: 'B1+1', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();

    const calls = countingEvaluator(runtime);
    const first = runtime.recomputeAffected([{ row: 0, col: 0 }]);
    assert.equal(first.get('0:1'), 4);
    assert.equal(first.get('0:2'), 5);
    assert.equal(calls.length, 2, 'both formulas are evaluated on the first edit');
    assert.equal(runtime.dirtyStats.snapshots, 2);

    // The very same value again: no input changed, so no formula is evaluated.
    calls.length = 0;
    const second = runtime.recomputeAffected([{ row: 0, col: 0 }]);
    assert.equal(second.get('0:2'), 5, 'the stored value is still returned');
    assert.equal(calls.length, 0, 'a duplicate edit must not run the evaluator');
    assert.ok(runtime.dirtyStats.skipped >= 2, 'both dependents were skipped');
});

test('a real value change recomputes the transitive chain', () => {
    const cells = cellsFrom({
        '0:0': { value_type: 'number', value: 2 },
        '0:1': { value_type: 'formula', formula: 'A1*2', value: null },
        '0:2': { value_type: 'formula', formula: 'B1+1', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    runtime.recomputeAffected([{ row: 0, col: 0 }]);

    const calls = countingEvaluator(runtime);
    cells.set('0:0', { value_type: 'number', value: 5 });
    runtime.syncCells([{ row: 0, column: 0 }]);
    const results = runtime.recomputeAffected([{ row: 0, col: 0 }]);
    assert.equal(results.get('0:1'), 10);
    assert.equal(results.get('0:2'), 11);
    assert.equal(calls.length, 2, 'a real change recomputes both formulas');
});

test('editing the formula text invalidates that formula\'s snapshot', () => {
    const cells = cellsFrom({
        '0:0': { value_type: 'number', value: 3 },
        '0:1': { value_type: 'formula', formula: 'A1*2', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    runtime.recomputeAffected([{ row: 0, col: 0 }]); // snapshot: A1*2 -> 6

    // Change the formula to one reading the same cell but a different op.
    cells.set('0:1', { value_type: 'formula', formula: 'A1+100', value: null });
    runtime.recalc.registerFormula(0, 1, 'A1+100',
        (f) => ['0:0']);
    const results = runtime.recomputeAffected([{ row: 0, col: 1 }]);
    assert.equal(results.get('0:1'), 103, 'the edited formula must be recomputed');
});
