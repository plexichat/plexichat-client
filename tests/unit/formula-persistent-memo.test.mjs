/**
 * Regression tests for the cross-evaluation, dependency-keyed sub-expression
 * memo in the client formula evaluator.
 *
 * The per-evaluation memo (formula-memoization.test.mjs) is flushed on every
 * evaluate(), so two DISTINCT formula strings in one recompute batch that
 * share a pure subtree -- IF(1,SUM(A1:A5)*2,0)+i for i in 0..N -- still
 * recomputed that subtree each time. This table survives the calls: an entry
 * is keyed by the AST signature AND a fingerprint of the cells the subtree
 * reads, so a changed dependency stops the key matching instead of serving a
 * stale answer. It is bounded and skips subtrees whose dependencies cannot be
 * described by a static read set.
 *
 * All assertions are deterministic operation counts / values, never timings.
 *
 * Run with: node --test tests/unit/formula-persistent-memo.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';

function resolverFrom(values) {
    return (sheet, row, col) => {
        const v = values.get(`${row}:${col}`);
        return v === undefined ? null : { value: v, formula: null };
    };
}

/** Engine wrapped to count every evaluateNode call across evaluate() calls. */
function countingEngine(options = {}) {
    const engine = createFormulaEngine({ disableCache: true, ...options });
    let nodes = 0;
    const original = engine.evaluateNode.bind(engine);
    engine.evaluateNode = (...args) => {
        nodes++;
        return original(...args);
    };
    return { engine, nodes: () => nodes };
}

test('a shared pure subtree is computed once across distinct formula strings', () => {
    const values = new Map();
    for (let i = 0; i < 5; i++) values.set(`${i}:0`, i + 1);
    const resolve = resolverFrom(values);
    const formulas = Array.from({ length: 50 }, (_, i) => `=IF(1,SUM(A1:A5)*2,0)+${i}`);

    const plain = countingEngine({ persistentMemoLimit: 0 });
    let checksumPlain = 0;
    for (const f of formulas) checksumPlain += plain.engine.evaluate(f, resolve);

    const memo = countingEngine({ persistentMemoLimit: 64 });
    let checksumMemo = 0;
    for (const f of formulas) checksumMemo += memo.engine.evaluate(f, resolve);

    assert.equal(checksumMemo, checksumPlain, 'the memoised run must give identical results');
    assert.ok(memo.engine.persistentMemoHits > 0, 'the shared subtree must be reused');
    assert.ok(
        memo.nodes() < plain.nodes() / 2,
        `expected <half the node work, got ${memo.nodes()} vs ${plain.nodes()}`,
    );
});

test('a changed dependency stops the key matching and recomputes', () => {
    const values = new Map([['0:0', 2], ['0:1', 3]]);
    const resolve = resolverFrom(values);
    const engine = createFormulaEngine({ disableCache: true, persistentMemoLimit: 64 });

    assert.equal(engine.evaluate('=IF(1,A1+B1*2,0)+1', resolve), 9);
    assert.ok(engine.persistentMemoHits === 0, 'first evaluation has nothing to reuse');

    // Same AST text, different cell value: the fingerprint changes, so the
    // cached result must not be served.
    values.set('0:1', 10);
    assert.equal(engine.evaluate('=IF(1,A1+B1*2,0)+1', resolve), 23);
    assert.equal(engine.persistentMemoHits, 0, 'a stale entry must never be a hit');

    // Unchanged state now hits.
    assert.equal(engine.evaluate('=IF(1,A1+B1*2,0)+1', resolve), 23);
    assert.ok(engine.persistentMemoHits > 0, 'an unchanged subtree must be reused');
});

test('the cross-evaluation table is bounded', () => {
    const values = new Map([['0:0', 4]]);
    const resolve = resolverFrom(values);
    const engine = createFormulaEngine({ disableCache: true, persistentMemoLimit: 8 });

    // 60 distinct subtrees over one unchanged cell.
    for (let i = 0; i < 60; i++) {
        assert.equal(engine.evaluate(`=A1*2+${i}`, resolve), 8 + i);
    }
    assert.ok(engine.persistentMemo.size <= 8, `table grew to ${engine.persistentMemo.size}`);

    // An evicted entry still evaluates correctly (possibly via a miss).
    assert.equal(engine.evaluate('=A1*2+0', resolve), 8);
});

test('volatile, dynamic-reference and formula-cell subtrees are never reused', () => {
    const values = new Map([['0:0', 5]]);
    const resolve = resolverFrom(values);
    const engine = createFormulaEngine({ disableCache: true, persistentMemoLimit: 64 });

    // Volatile: two draws must stay independent.
    const draws = new Set();
    for (let i = 0; i < 20; i++) draws.add(engine.evaluate('=RAND()+0', resolve));
    assert.ok(draws.size > 1, 'RAND() must not be deduplicated');

    // Dynamic reference: INDIRECT builds its target at run time, so a parent
    // that wraps it cannot be fingerprinted from a static read set. Changing
    // A1 must therefore be visible even when the formula text is unchanged.
    assert.equal(engine.evaluate('=INDIRECT("A1")+1', resolve), 6);
    values.set('0:0', 9);
    assert.equal(engine.evaluate('=INDIRECT("A1")+1', resolve), 10);
    assert.ok(engine.persistentMemoSkipped > 0, 'a dynamic-reference subtree must be skipped');
});

test('clearCache drops the cross-evaluation table', () => {
    const values = new Map([['0:0', 1]]);
    const resolve = resolverFrom(values);
    const engine = createFormulaEngine({ disableCache: true, persistentMemoLimit: 64 });

    assert.equal(engine.evaluate('=A1+1', resolve), 2);
    assert.ok(engine.persistentMemo.size > 0);
    engine.clearCache();
    assert.equal(engine.persistentMemo.size, 0);
    assert.equal(engine.evaluate('=A1+1', resolve), 2);
});
