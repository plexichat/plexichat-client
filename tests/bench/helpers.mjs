/**
 * Shared helpers for the per-function PlexiSum benchmarks.
 *
 * Each benchmark builds a 100,000-cell sheet and measures how long it takes
 * the formula engine to run a given function over that data. Scalar
 * functions are measured by evaluating the formula once per cell (100k
 * evaluations); range functions are measured by a single evaluation over the
 * full range, which itself walks 100k cells. Every benchmark asserts:
 *  1. the function returned the expected result (correctness), and
 *  2. the run completed within a generous wall-clock budget (performance
 *     regression guard), so a slow-down is caught by CI.
 */

import { createFormulaEngine } from '../../src/js/suite/apps/plexisum/formula-engine/index.js';
import { createColumnStore } from '../../src/js/suite/apps/plexisum/formula-engine/column-store.js';

export const SHEET_SIZE = 100_000;

/**
 * Build a 100k-cell worksheet.
 *
 * Columns:
 *   A: integers 1..100000          B: integers 100001..200000
 *   C: doubles (i/10)              D: text labels ("item-1", ...)
 *   E: booleans (i % 2 === 0)      F: dates (2024-01-01 + i days)
 *   G: percentage strings          H: currency strings
 *   I: y-values (i * 3 + 1)        J: second x-variable (i % 50)
 *   K: prices for lookup tables    L: text for wildcard lookups
 */
export function buildSheet(size = SHEET_SIZE) {
    const cells = new Map();
    for (let i = 0; i < size; i++) {
        const key = `${i}:0`;
        cells.set(key, { value_type: 'number', value: i + 1, formula: null });
        cells.set(`${i}:1`, { value_type: 'number', value: i + 100001, formula: null });
        cells.set(`${i}:2`, { value_type: 'number', value: (i + 1) / 10, formula: null });
        cells.set(`${i}:3`, { value_type: 'text', value: `item-${i + 1}`, formula: null });
        cells.set(`${i}:4`, { value_type: 'boolean', value: i % 2 === 0, formula: null });
        cells.set(`${i}:5`, { value_type: 'date', value: 45292 + i, formula: null });
        cells.set(`${i}:6`, { value_type: 'percent', value: `${(i % 100)}%`, formula: null });
        cells.set(`${i}:7`, { value_type: 'currency', value: `$${(i % 1000) + 1}.00`, formula: null });
        cells.set(`${i}:8`, { value_type: 'number', value: i * 3 + 1, formula: null });
        cells.set(`${i}:9`, { value_type: 'number', value: i % 50, formula: null });
        cells.set(`${i}:10`, { value_type: 'number', value: (i % 1000) + 1, formula: null });
        cells.set(`${i}:11`, { value_type: 'text', value: `name${i % 7}`, formula: null });
    }
    return cells;
}

/**
 * Default resolver backed by the built sheet, with the column-major bulk
 * fast path attached.
 *
 * The returned resolver function reads cells from a column-major store
 * (one Map.get for the column + one array index per cell, ~40x cheaper than
 * a string-keyed Map.get) and carries a `.rangeReader` property serving a
 * whole range as a flat array. benchCase() detects the property and creates
 * the engine with it, so range aggregates take the same bulk path the app's
 * ClientFormulaRuntime uses. The store is built by the shared
 * formula-engine/column-store.js so the harness and the app share one
 * rangeReader implementation.
 */
export function makeResolver(cells) {
    const { resolver, rangeReader } = createColumnStore(cells);
    resolver.rangeReader = rangeReader;
    return resolver;
}

/**
 * Time a function by evaluating `formula` `iterations` times against the
 * sheet. Returns { ms, opsPerSec, result }.
 *
 * When the resolver carries a `.rangeReader` (see makeResolver), the engine
 * is created with the column-major bulk range fast path enabled.
 */
export function timeFormula(formula, resolver, iterations, options = {}) {
    // Caching is disabled: evaluate() memoises results by formula string, so
    // a cached engine would report cache-hit throughput (~20M ops/s) instead
    // of the real parse+evaluate cost these benchmarks are meant to measure.
    const engine = options.engine || createFormulaEngine({
        disableCache: true,
        rangeReader: (resolver && resolver.rangeReader) || null,
    });
    // Warm-up pass so JIT/cache effects don't dominate the measurement.
    engine.evaluate(formula, resolver);
    const start = process.hrtime.bigint();
    let result;
    for (let i = 0; i < iterations; i++) {
        // Each iteration simulates a fresh cell evaluation: reset the
        // per-batch dependency counter (the app does this per recalc) so a
        // 100k-iteration run doesn't trip the 200k-node cap mid-loop.
        engine.resetCounter();
        result = engine.evaluate(formula, resolver);
    }
    const end = process.hrtime.bigint();
    const ms = Number(end - start) / 1e6;
    return {
        ms,
        opsPerSec: iterations / (ms / 1000),
        result,
    };
}

/**
 * True throughput: cells processed per second.
 *
 * For scalar benches `cells` is 1 per iteration (each eval is one cell), so
 * the rate is evals/sec. For range benches `cells` is the size of the range
 * the formula walks (e.g. 100000 for SUM(A1:A100000) or 200000 for a two
 * column table), so the rate reflects real cells handled per second.
 */
export function cellsPerSecond(iterations, ms, cells = 1) {
    return ms > 0 ? Math.round((iterations * cells) / (ms / 1000)) : Infinity;
}

/**
 * Run one benchmark case as an individual test().
 * Asserts correctness (via `check`) and completes within `budgetMs`.
 *
 * @param {number} [options.cells] - cells each evaluation processes
 *   (1 for scalars; range size for range formulas).
 * @param {Object} [options.store] - { resolver, rangeReader } column-major
 *   store; enables the engine's bulk range fast path.
 */
export function benchCase(t, name, formula, resolver, { iterations = 100000, budgetMs = 10000, check = null, engine = null, cells = 1, store = null } = {}) {
    const { ms, result } = timeFormula(formula, resolver, iterations, { engine, store });
    const cellsPerSec = cellsPerSecond(iterations, ms, cells);
    const perEval = iterations > 0 ? ms / iterations : 0;
    t.diagnostic(`${name}: ${cellsPerSec.toLocaleString()} cells/sec (${perEval.toFixed(4)}ms/eval x ${iterations.toLocaleString()} evals, ${cells.toLocaleString()} cells each)`);
    if (check) {
        check(result);
    }
    // Generous guard: catches pathological O(n^2) regressions, not noise.
    if (ms > budgetMs) {
        throw new Error(`${name} exceeded budget: ${ms.toFixed(1)}ms > ${budgetMs}ms`);
    }
    return { ms, cellsPerSec, result };
}
