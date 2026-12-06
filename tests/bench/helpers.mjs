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

import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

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
/**
 * The factor a per-case wall-clock budget is scaled by.
 *
 * The budget is a regression guard, not a measurement of the box. This bench job
 * runs on a shared runner: 8 cores, no cap on how many jobs the runner takes, and
 * the other repository's pipeline on the same host. BETAINV measured 11.0s under
 * that load for a case that takes 5.1s idle, and the bench job failed with
 * nothing having regressed -- the budget was reading the machine. Two cases were
 * given smaller iteration counts for it, which fixes those two; this fixes the
 * reading for every case.
 *
 * The scaling is the one ``performance:no_slow_tests`` already applies to its
 * ceilings: the 1-minute load average per usable core, clamped to [1, 4], so a
 * permanently loaded box cannot hide a regression -- at the cap a case still has
 * to be four times its budget.
 */
export function budgetFactor(maxFactor = 4) {
    let load;
    try {
        load = Number.parseFloat(readFileSync('/proc/loadavg', 'utf8').split(/\s+/)[0]);
    } catch {
        return 1;
    }
    const cores = availableParallelism();
    if (!Number.isFinite(load) || !Number.isFinite(cores) || cores < 1) return 1;
    return Number(Math.min(Math.max(load / cores, 1), maxFactor).toFixed(2));
}

export function benchCase(t, name, formula, resolver, { iterations = 100000, budgetMs = 10000, check = null, engine = null, cells = 1, store = null } = {}) {
    const factor = budgetFactor();
    // Do less work on a loaded box instead of waiting longer for the same work.
    // Scaling the budget alone (the previous behaviour) absorbed the load in
    // the verdict but not in the wall clock: the suite took 105s with the box
    // to itself and 337s beside lint and sast, because every one of its 266
    // cases ran the full iteration count at the load factor. Dividing the
    // iteration count by the same factor keeps each case at its idle cost, so
    // the job's duration stops tracking the neighbours -- and the budget stays
    // the nominal one, because the planned work is what it was written for.
    const runs = Math.max(1, Math.round(iterations / factor));
    const budget = budgetMs;
    const { ms, result } = timeFormula(formula, resolver, runs, { engine, store });
    const cellsPerSec = cellsPerSecond(runs, ms, cells);
    const perEval = runs > 0 ? ms / runs : 0;
    const scaled = runs === iterations
        ? ''
        : ` (${iterations.toLocaleString()} at rest, /${factor} machine factor)`;
    t.diagnostic(`${name}: ${cellsPerSec.toLocaleString()} cells/sec (${perEval.toFixed(4)}ms/eval x ${runs.toLocaleString()} evals${scaled}, ${cells.toLocaleString()} cells each)`);
    if (check) {
        check(result);
    }
    // Generous guard: catches pathological O(n^2) regressions, not noise. It is
    // scaled by the load the box is carrying (see budgetFactor) so the job reads
    // the code rather than the neighbours.
    if (ms > budget) {
        throw new Error(
            `${name} exceeded budget: ${ms.toFixed(1)}ms > ${budget.toFixed(0)}ms`
                + (factor > 1 ? ` (x${factor} machine factor)` : ''),
        );
    }
    return { ms, cellsPerSec, result };
}
