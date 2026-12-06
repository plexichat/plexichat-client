/**
 * Focused regression tests for the indexed dependency graph.
 *
 * Before: registering n formulas cost O(n²) because each registration walked
 * every reverse bucket to clear old edges; estimateImpact regex-scanned every
 * formula for every change.
 * After: forward + reverse maps make re-registration O(own refs) and impact
 * estimation O(direct dependents).
 *
 * Run with: node --test tests/unit/formula-dependency-index.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DependencyIndex } from '../../src/js/suite/apps/plexisum/formula-engine/dependency-index.js';
import { ClientFormulaRuntime, extractRefs } from '../../src/js/suite/apps/plexisum/client-formulas.js';

function cellsFrom(obj) {
    const cells = new Map();
    for (const [key, value] of Object.entries(obj)) cells.set(key, value);
    return cells;
}

test('transitive dependencies are discovered via the reverse index', () => {
    const index = new DependencyIndex();
    // B2 reads A1:A2; C1 reads B2.
    index.registerFormula(1, 1, 'SUM(A1:A2)', extractRefs);
    index.registerFormula(0, 2, 'B2*2', extractRefs);
    const affected = index.getAffectedFormulas([{ row: 0, col: 0 }]);
    assert.ok(affected.has('1:1'), 'B2 must be affected directly');
    assert.ok(affected.has('0:2'), 'C1 must be affected transitively');
});

test('re-registering one formula never scans unrelated dependency buckets', () => {
    const index = new DependencyIndex();
    // 400 formulas, each with a single unique reference A1, A2, A3, ...
    for (let i = 0; i < 400; i++) {
        index.registerFormula(i, 5, `A${i + 1}*2`, extractRefs);
    }
    // Re-register just one formula with a different ref (A999).
    index.resetCounters();
    index.registerFormula(0, 5, 'A999*2', extractRefs);

    // The old implementation walked all 400 reverse buckets here. The indexed
    // one touches only the single old edge belonging to this formula.
    assert.ok(
        index.clearVisits <= 2,
        `re-registration visited ${index.clearVisits} reverse buckets (expected <= 2)`,
    );
    assert.ok(!index.getDependents(0, 0).has('0:5'), 'old edge must be gone');
    assert.ok(index.getDependents(998, 0).has('0:5'), 'new edge must be present');
});

test('estimateImpact looks up dependents instead of scanning all formulas', () => {
    const index = new DependencyIndex();
    for (let i = 0; i < 1000; i++) {
        // 1000 formulas each reading their own cell Z{n}; none reads A1.
        index.registerFormula(i, 24, `Z${i + 1}*1`, extractRefs);
    }
    index.registerFormula(0, 0, 'B1*1', extractRefs); // formula in A1, reads B1
    index.registerFormula(1, 26, 'A1+41', extractRefs); // the single A1 dependent

    index.resetCounters();
    const impacted = index.estimateImpact([{ row: 0, col: 0 }]);
    assert.ok(impacted.has('1:26'), 'the dependent formula must be found');
    assert.equal(index.impactVisits, 1, 'only the one real dependent may be visited');
    assert.ok(impacted.size <= 2, 'impact must not include all 1000 formulas');
});

test('ClientFormulaRuntime uses the indexed graph for incremental recalc', () => {
    const cells = cellsFrom({
        '0:0': { value_type: 'number', value: 10 },
        '1:1': { value_type: 'formula', formula: 'A1*2', value: null },
        '0:2': { value_type: 'formula', formula: 'B2+1', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    const results = runtime.recomputeAffected([{ row: 0, col: 0 }]);
    assert.equal(results.get('1:1'), 20);
    assert.equal(results.get('0:2'), 21);
});

test('an edited formula cell still recomputes its own result', () => {
    const cells = cellsFrom({
        '0:0': { value_type: 'number', value: 3 },
        '1:0': { value_type: 'formula', formula: 'A1*4', value: null },
    });
    const runtime = new ClientFormulaRuntime(cells);
    runtime.indexFormulas();
    runtime.recalc.registerFormula(1, 0, 'A1*4', extractRefs);
    const results = runtime.recomputeAffected([{ row: 1, column: 0 }]);
    assert.equal(results.get('1:0'), 12);
});
