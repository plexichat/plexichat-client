#!/usr/bin/env node
/**
 * Head-to-head formula-engine benchmark: PlexiSum's client engine vs Univer's
 * built-in engine (@univerjs/engine-formula, pinned 0.25.1).
 *
 * Protocol:
 *  - Ours:  warm engine, disableCache, per-eval timing over N reps (identical
 *           to tests/bench/*.mjs), 100k-cell ranges.
 *  - Univer: one headless engine (no DOM, no worker — main-thread executor),
 *           one workbook unit reused across reps. Each rep dirties the formula
 *           cell via SetRangeValuesCommand and times until calculationEnd.
 *
 * Run: node scripts/bench-univer.mjs [formula-filter]
 */
import { performance } from 'node:perf_hooks';

import { createFormulaEngine } from '../src/js/suite/apps/plexisum/formula-engine/index.js';
import { buildSheet, makeResolver } from '../tests/bench/helpers.mjs';

import { Univer, UniverInstanceType } from '@univerjs/core';
import { FUniver } from '@univerjs/core/facade';
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula';
import { UniverSheetsPlugin } from '@univerjs/sheets';
// Side-effect imports: extend the FUniver facade with the workbook/sheet API
// (getActiveWorkbook) and the formula API (getFormula) — same wiring the
// app's renderer adapter uses.
import '@univerjs/engine-formula/facade';
import '@univerjs/sheets/facade';
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula';

const N = 100000;
const REPS = 12;

const CASES = [
    { label: 'SUM',       formula: '=SUM(A1:A100000)',          expected: 5000050000, cells: N, cols: 1 },
    { label: 'AVERAGE',   formula: '=AVERAGE(A1:A100000)',      expected: 50000.5,     cells: N, cols: 1 },
    { label: 'COUNT',     formula: '=COUNT(A1:A100000)',        expected: N,           cells: N, cols: 1 },
    { label: 'MAX',       formula: '=MAX(A1:A100000)',          expected: N,           cells: N, cols: 1 },
    { label: 'MEDIAN',    formula: '=MEDIAN(A1:A100000)',       expected: 50000.5,     cells: N, cols: 1 },
    { label: 'LARGE',     formula: '=LARGE(A1:A100000, 3)',     expected: N - 2,       cells: N, cols: 1 },
    { label: 'VLOOKUP',   formula: '=VLOOKUP(100000, A1:B100000, 2, FALSE)', expected: 200000, cells: N, cols: 2 },
];

const filter = process.argv[2];
const cases = filter ? CASES.filter((c) => c.label.toLowerCase().includes(filter.toLowerCase())) : CASES;

function fmt(n) {
    return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
}

// ── Ours ────────────────────────────────────────────────────────────────────
function benchOurs(c) {
    const cells = buildSheet();
    const r = makeResolver(cells);
    const engine = createFormulaEngine({ disableCache: true, rangeReader: r.rangeReader });
    for (let w = 0; w < 5; w++) { engine.resetCounter(); engine.evaluate(c.formula, r); }
    const times = [];
    for (let i = 0; i < REPS; i++) {
        engine.resetCounter();
        const t0 = performance.now();
        const result = engine.evaluate(c.formula, r);
        times.push(performance.now() - t0);
        if (result !== c.expected && typeof result !== 'object') {
            console.error(`  [ours] ${c.label}: expected ${c.expected}, got ${result}`);
        }
    }
    times.sort((a, b) => a - b);
    const best = times[0];
    return { ms: best, cps: (c.cells / best) * 1000 };
}

// ── Univer ──────────────────────────────────────────────────────────────────
async function setupUniver() {
    const univer = new Univer({ locale: 'enUS', locales: { enUS: {} } });
    univer.registerPlugins([
        [UniverSheetsPlugin],
        [UniverFormulaEnginePlugin],
        [UniverSheetsFormulaPlugin],
    ]);
    const api = FUniver.newAPI(univer);
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
        name: 'bench',
        sheetOrder: ['s1'],
        sheets: {
            s1: {
                id: 's1',
                name: 'Sheet1',
                rowCount: N + 2,
                columnCount: 4,
                cellData: {},
            },
        },
    });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    const workbook = api.getActiveWorkbook();
    const sheet = workbook.getActiveSheet();
    return { api, sheet };
}

async function calcOnce(api, mutate) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            try { api.getFormula().executeCalculation(); } catch { /* ignore */ }
        }, 2);
        const sub = api.getFormula().calculationEnd(() => {
            clearTimeout(timer);
            sub.dispose();
            resolve();
        });
        try { mutate(); } catch { clearTimeout(timer); sub.dispose(); resolve(); }
    });
}

async function benchUniver(c) {
    const { api, sheet } = await setupUniver();
    // Seed data columns once (reused across reps).
    const matrix = {};
    for (let r = 0; r < N; r++) {
        if (!matrix[r]) matrix[r] = {};
        matrix[r][0] = { v: r + 1 };
        if (c.cols > 1) matrix[r][1] = { v: (r + 1) * 2 };
    }
    sheet.getRange(0, 0, N, c.cols).setValues(matrix);

    // Warm-up: first calculation of the target formula.
    await calcOnce(api, () => sheet.getRange(0, c.cols).setValue({ f: c.formula }));

    const times = [];
    for (let i = 0; i < REPS; i++) {
        const t0 = performance.now();
        await calcOnce(api, () => sheet.getRange(0, c.cols).setValue({ f: c.formula }));
        times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const best = times[0];

    let actual = null;
    try { actual = sheet.getRange(0, c.cols).getValue(); } catch { /* ignore */ }
    const flat = actual && typeof actual === 'object' && 'v' in actual ? actual.v : actual;
    if (Number(flat) !== Number(c.expected)) {
        console.error(`  [univer] ${c.label}: expected ${c.expected}, got ${flat}`);
    }
    api.getActiveWorkbook()?.dispose?.();
    return { ms: best, cps: (c.cells / best) * 1000 };
}

// ── Runner ──────────────────────────────────────────────────────────────────
console.log(`Head-to-head formula engine benchmark (${N}-cell ranges, best of ${REPS} reps)\n`);
console.log('  ours:   PlexiSum client engine (warm, no cache)');
console.log('  univer: @univerjs/engine-formula 0.25.1 (main-thread executor, edit-triggered)\n');

const rows = [];
for (const c of cases) {
    const ours = benchOurs(c);
    const univer = await benchUniver(c);
    const ratio = univer.ms / ours.ms;
    rows.push({ ...c, ours, univer, ratio });
    console.log(
        `${c.label.padEnd(9)} ours ${ours.ms.toFixed(2).padStart(7)} ms (${fmt(ours.cps).padStart(5)} cells/s)   ` +
        `univer ${univer.ms.toFixed(2).padStart(7)} ms (${fmt(univer.cps).padStart(5)} cells/s)   ` +
        `univer/ours ${ratio.toFixed(1)}x`
    );
}

console.log('\n  Note: ours measures bare per-formula evaluation; univer includes');
console.log('  dirty-marking + dependency tracking + result write-back per edit.');
console.log(`  Best-case univer ms: ${Math.min(...rows.map((r) => r.univer.ms)).toFixed(2)} vs ours ${Math.min(...rows.map((r) => r.ours.ms)).toFixed(2)}.`);
