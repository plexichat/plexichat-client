/**
 * Deterministic operation-count tests for the formula engine's AST reuse and
 * range-materialisation bound.
 *
 * These assert COUNTS (parse calls, AST node evaluations, cells materialised,
 * resolver reads) rather than wall-clock time, so they are stable in CI. They
 * pin that an unchanged formula is tokenized/parsed once, that reusing its AST
 * never serves stale cell values, and that a range too large to materialise is
 * rejected before touching a single cell while the flat aggregate streams stay
 * unbounded.
 *
 * Run with: node --test tests/unit/formula-ast-reuse-perf.test.mjs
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

test('an unchanged formula is tokenized and parsed only once', () => {
    const resolve = resolverFrom(new Map([['0:0', 5], ['0:1', 7]]));
    const reused = createFormulaEngine({ disableCache: true });
    const fresh = createFormulaEngine({ disableCache: true, disableParseCache: true });
    const formula = '=(A1+B1)*2';

    assert.equal(reused.evaluate(formula, resolve), 24);
    assert.equal(reused.evaluate(formula, resolve), 24);
    assert.equal(reused.parseCacheMisses, 1, 'the first evaluation must parse once');
    assert.equal(reused.parseCacheHits, 1, 'the second evaluation must reuse the AST');
    assert.equal(reused.parseCache.size, 1);

    // With the parse cache off, the same text is tokenized on every call.
    assert.equal(fresh.evaluate(formula, resolve), 24);
    assert.equal(fresh.evaluate(formula, resolve), 24);
    assert.equal(fresh.parseCacheMisses, 2, 'no cache means two parses');
    assert.equal(fresh.parseCacheHits, 0);
    assert.equal(fresh.parseCache.size, 0);
});

test('reusing an AST keeps the same node work and still reads changed cells', () => {
    const values = new Map([['0:0', 5], ['0:1', 7]]);
    const resolve = resolverFrom(values);
    const engine = createFormulaEngine({ disableCache: true });

    assert.equal(engine.evaluate('=A1+B1', resolve), 12);
    const firstUsed = engine.used;
    values.set('0:1', 10);
    assert.equal(engine.evaluate('=A1+B1', resolve), 15, 'the new cell value must be read');
    assert.equal(engine.used, firstUsed, 'the shared AST costs the same node work');
    assert.equal(engine.parseCacheHits, 1);
});

test('the parse cache is bounded and evicted entries still parse correctly', () => {
    const resolve = resolverFrom(new Map());
    const engine = createFormulaEngine({ disableCache: true, parseCacheLimit: 4 });

    for (let i = 0; i < 40; i++) {
        assert.equal(engine.evaluate(`=${i}+1`, resolve), i + 1);
    }
    assert.equal(engine.parseCache.size, 4, 'cache must never exceed its cap');
    assert.equal(engine.parseCacheMisses, 40);
    assert.equal(engine.parseCacheHits, 0);

    // An entry still resident after eviction is a hit; an evicted one parses
    // again but still evaluates to the right answer.
    assert.equal(engine.evaluate('=39+1', resolve), 40);
    assert.equal(engine.parseCacheHits, 1);
    assert.equal(engine.evaluate('=0+1', resolve), 1);
    assert.equal(engine.parseCacheMisses, 41);
    assert.equal(engine.parseCache.size, 4);
});

test('a range past MAX_BLOCK_CELLS is rejected before reading any cell', () => {
    let reads = 0;
    const resolver = (sheet, row, col) => {
        reads++;
        return null;
    };
    const engine = createFormulaEngine({ disableCache: true });

    // 1,048,577 cells is one past the 1,048,576-cell cap.
    assert.equal(engine.evaluate('=INDEX(A1:A1048577, 1)', resolver), '#NUM!');
    assert.equal(reads, 0, 'no cell may be read before the block is rejected');
    assert.equal(engine.materializedCells, 0, 'no matrix may be materialised');

    // The bound counts cells, so a wide-but-short block is caught too:
    // 2 columns x 600,000 rows = 1,200,000 cells.
    assert.equal(engine.evaluate('=INDEX(A1:B600000, 1, 1)', resolver), '#NUM!');
    assert.equal(reads, 0);
    assert.equal(engine.materializedCells, 0);
});

test('a range under the cap still materialises into a matrix', () => {
    const resolve = resolverFrom(new Map([['0:0', 1], ['1:0', 2], ['2:0', 3]]));
    const engine = createFormulaEngine({ disableCache: true });
    assert.deepEqual(engine.evaluate('=A1:A3', resolve), [[1], [2], [3]]);
    assert.equal(engine.materializedCells, 3);
});

test('flat aggregate streams a range without materialising a matrix', () => {
    const values = new Map();
    for (let i = 0; i < 1000; i++) values.set(`${i}:0`, i + 1);
    let reads = 0;
    const resolver = (sheet, row, col) => {
        reads++;
        const v = values.get(`${row}:${col}`);
        return v === undefined ? null : { value: v, formula: null };
    };
    const engine = createFormulaEngine({ disableCache: true });
    assert.equal(engine.evaluate('SUM(A1:A1000)', resolver), 500500);
    assert.equal(reads, 1000, 'each cell is visited once');
    assert.equal(engine.materializedCells, 0, 'the flat path never builds a matrix');
});
