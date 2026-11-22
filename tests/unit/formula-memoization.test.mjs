/**
 * Focused regression tests for bounded sub-expression memoisation in the
 * client formula evaluator.
 *
 * Before: every AST node in a formula was evaluated on every occurrence, so
 *   (A1+B1)*(A1+B1) walked the same A1+B1 subtree twice and a repeated
 *   SUM(A1:A10) aggregated the same range over and over.
 * After: a bounded, per-evaluation table keys composite pure subtrees by a
 *   canonical structural signature, so a repeated subtree is computed once.
 *
 * Run with: node --test tests/unit/formula-memoization.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

function values(map) {
    return (sheet, row, col) => {
        const cell = map.get(`${row}:${col}`);
        return cell ? { value: cell, formula: null } : null;
    };
}

test('repeated sub-expressions are memoised (fewer node evaluations)', () => {
    const map = new Map([['0:0', 5], ['0:1', 7]]);
    const resolve = values(map);

    const plain = createFormulaEngine({ disableCache: true, memoLimit: 0 });
    const memo = createFormulaEngine({ disableCache: true, memoLimit: 64 });

    assert.equal(plain.evaluate('=(A1+B1)*(A1+B1)', resolve), 144);
    assert.equal(memo.evaluate('=(A1+B1)*(A1+B1)', resolve), 144);

    // Without memoisation the two identical A1+B1 subtrees are both walked.
    // With it the second occurrence is a single table hit: strictly fewer
    // real node evaluations for the identical answer.
    assert.ok(
        memo.used < plain.used,
        `memoised run evaluated ${memo.used} nodes vs ${plain.used} without a memo`,
    );
    assert.ok(memo.memoHits >= 1, 'the second A1+B1 must be a memo hit');
    assert.ok(memo.memoMisses >= 1, 'the first A1+B1 must be a real evaluation');
});

test('repeated function-call subtrees reuse their result', () => {
    const map = new Map();
    for (let i = 0; i < 10; i++) map.set(`${i}:0`, i + 1);
    const resolve = values(map);
    const engine = createFormulaEngine({ disableCache: true, memoLimit: 64 });

    assert.equal(engine.evaluate('=SUM(A1:A10)+SUM(A1:A10)', resolve), 110);
    assert.ok(engine.memoHits >= 1, 'the second identical SUM must be a memo hit');
});

test('volatile functions are never memoised', () => {
    const resolve = values(new Map());
    const engine = createFormulaEngine({ disableCache: true, memoLimit: 64 });

    // Two draws in one formula must stay independent. If RAND() were keyed by
    // its (identical) text the second call would reuse the first's number and
    // the two halves of RAND()-RAND() would always be exactly equal.
    const draws = new Set();
    for (let i = 0; i < 20; i++) {
        draws.add(engine.evaluate('=RAND()', resolve));
    }
    assert.equal(engine.memoHits, 0, 'a volatile subtree must never be a memo hit');
    assert.ok(draws.size > 1, 'RAND() must produce different draws across evaluations');
});

test('the memo table is bounded', () => {
    const map = new Map([['0:0', 3], ['0:1', 4]]);
    const resolve = values(map);
    // A formula with many distinct composite sub-expressions.
    const formula = '=' + Array.from({ length: 40 }, (_, i) => `(A1+B1)*${i}`).join('+');

    const engine = createFormulaEngine({ disableCache: true, memoLimit: 5 });
    engine.evaluate(formula, resolve);
    assert.ok(engine.memo.size <= 5, `memo grew to ${engine.memo.size} entries with a cap of 5`);
});

test('memo results never survive a cell-value change between evaluations', () => {
    const map = new Map([['0:0', 5], ['0:1', 7]]);
    const resolve = values(map);
    const engine = createFormulaEngine({ disableCache: true, memoLimit: 64 });

    assert.equal(engine.evaluate('=(A1+B1)*2', resolve), 24);
    assert.ok(engine.memo.size > 0, 'first evaluation should populate the memo');

    map.set('0:1', 10);
    // The fresh top-level evaluate clears the sub-expression table, so the
    // changed cell is read instead of reusing the stale A1+B1 result.
    assert.equal(engine.evaluate('=(A1+B1)*2', resolve), 30);
});
