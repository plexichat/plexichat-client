/**
 * Performance regression tests for the formula evaluator.
 *
 * These pin ITERATION / OPERATION COUNTS rather than wall-clock time, so they
 * are deterministic in CI. A change that reintroduces an O(n²) scan, an
 * unbounded loop, or repeated evaluation of the same subtree fails here even
 * on a fast machine.
 *
 * Run with: node --test tests/unit/formula-evaluator-perf.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

function column(values) {
    const cells = new Map();
    for (let i = 0; i < values.length; i++) cells.set(`${i}:0`, values[i]);
    return cells;
}

test('a range aggregate reads each cell exactly once', () => {
    const values = column(Array.from({ length: 1000 }, (_, i) => i + 1));
    let reads = 0;
    const resolver = (sheet, row, col) => {
        reads++;
        const v = values.get(`${row}:${col}`);
        return v === undefined ? null : { value: v, formula: null };
    };
    const engine = createFormulaEngine({ disableCache: true });
    assert.equal(engine.evaluate('SUM(A1:A1000)', resolver), 500500);
    assert.equal(reads, 1000, 'each cell must be visited once, not re-scanned');
    // Aggregate cells are streamed straight to the accumulator, so the AST
    // is walked O(1) times rather than once per cell.
    assert.ok(engine.used <= 1001, `unexpected AST work: ${engine.used} node evaluations`);
});

test('a repeated subtree is evaluated once with memoisation', () => {
    const values = new Map([['0:0', 5], ['0:1', 7]]); // A1=5, B1=7
    const resolver = (sheet, row, col) => {
        const v = values.get(`${row}:${col}`);
        return v === undefined ? null : { value: v, formula: null };
    };
    const withMemo = createFormulaEngine({ disableCache: true, memoLimit: 64 });
    const noMemo = createFormulaEngine({ disableCache: true, memoLimit: 0 });
    const formula = '=(A1+B1)*(A1+B1)+(A1+B1)*(A1+B1)';

    assert.equal(withMemo.evaluate(formula, resolver), 288);
    assert.equal(noMemo.evaluate(formula, resolver), 288);
    assert.ok(
        withMemo.used < noMemo.used,
        `memoised: ${withMemo.used} node evaluations vs ${noMemo.used} unmemoised`,
    );
    assert.ok(withMemo.memoHits >= 2, `expected repeated-subtree hits, got ${withMemo.memoHits}`);
});

test('the dependency budget bounds node iterations', () => {
    const resolver = () => null;
    const engine = createFormulaEngine({ disableCache: true, maxDependencies: 20 });
    // A formula with far more than 20 nodes must be cut off by the guard.
    const long = '=' + Array.from({ length: 100 }, () => '1').join('+');
    assert.equal(engine.evaluate(long, resolver), '#NUM!');
    assert.ok(engine.used <= 21, `guard stopped at ${engine.used} nodes (expected <= 21)`);
});

test('cycles terminate instead of iterating without bound', () => {
    const cells = new Map([
        ['0:0', { value: null, formula: 'A1+1' }],
    ]);
    const resolver = (sheet, row, col) => cells.get(`${row}:${col}`) || null;
    const engine = createFormulaEngine({ disableCache: true, maxDependencies: 1000 });
    assert.equal(engine.evaluate('A1', resolver), '#CYCLE!');
    assert.ok(engine.used <= 1001, 'cycle detection must stop within the dependency budget');
});

test('the sub-expression cache is bounded under many distinct subtrees', () => {
    const resolver = (sheet, row, col) => ({ value: row + col + 1, formula: null });
    const engine = createFormulaEngine({ disableCache: true, memoLimit: 4 });
    let formula = '=';
    for (let i = 1; i <= 200; i++) {
        formula += (i === 1 ? '' : '+') + `(A${i}+B${i})`;
    }
    engine.evaluate(formula, resolver);
    assert.ok(engine.memo.size <= 4, `memo grew to ${engine.memo.size} entries with a cap of 4`);
});
