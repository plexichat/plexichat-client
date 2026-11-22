// Standalone before/after benchmark for the local-viewer selection-stats
// number formatter. The stats strip formats sum/average several times per
// render burst; the old path rebuilt an Intl.NumberFormat on every call.
//
// Run one implementation per process to avoid cross-run JIT/GC effects:
//   node tests/unit/_local-viewer-stats-bench.mjs naive
//   node tests/unit/_local-viewer-stats-bench.mjs memo
/* global process */
import { pathToFileURL } from 'node:url';

const REPO = '/root/code-plexichat/plexichat-client';
const mod = await import(
    pathToFileURL(REPO + '/src/js/suite/apps/plexisum/local-viewer/selection-stats.js').href
);

// A recurring pool of stats-like values (the same sums/averages tend to recur
// across selection drags and paint bursts).
const POOL = [];
for (let i = 0; i < 64; i += 1) POOL.push(Number(((i * 137) / 7).toFixed(6)));
const CALLS = 30000;
const MODE = process.argv[2] || 'memo';

function naiveFormat(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 }).format(value);
}

const fn = MODE === 'naive' ? naiveFormat : mod.formatStatNumber;
if (MODE === 'memo' && typeof mod.clearSelectionStatsCaches === 'function') {
    mod.clearSelectionStatsCaches();
}

// warm up
for (let i = 0; i < 2000; i += 1) fn(POOL[i % POOL.length]);

let best = Infinity;
let sink = '';
for (let round = 0; round < 3; round += 1) {
    const started = process.hrtime.bigint();
    for (let i = 0; i < CALLS; i += 1) sink = fn(POOL[i % POOL.length]);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (ms < best) best = ms;
}

const stats = typeof mod.getSelectionStatsCacheStats === 'function'
    ? mod.getSelectionStatsCacheStats()
    : null;
console.log(JSON.stringify({
    mode: MODE,
    calls: CALLS,
    bestMs: Number(best.toFixed(2)),
    sink: sink.length,
    stats,
}));
