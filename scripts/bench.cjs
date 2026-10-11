#!/usr/bin/env node
/**
 * PlexiSum per-function benchmark runner.
 *
 * Runs every tests/bench/*.bench.mjs file in its OWN process, one at a
 * time, with a per-file wall-clock timeout. A single pathological function
 * (or a hang) therefore fails only its own file and never stalls the rest
 * of the suite.
 *
 * Usage:
 *   node scripts/bench.cjs              # run every bench file
 *   node scripts/bench.cjs aggregate    # run only matching files
 *
 * Exit code is 1 when any file fails, hangs, or exceeds its budget.
 */

const { spawn } = require('node:child_process');
const { readdirSync } = require('node:fs');
const { join } = require('node:path');

const ROOT = join(__dirname, '..');
const BENCH_DIR = join(ROOT, 'tests', 'bench');
const PER_FILE_TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MS || 300_000);

const filter = process.argv[2];
let files = readdirSync(BENCH_DIR).filter(f => f.endsWith('.bench.mjs')).sort();
if (filter) files = files.filter(f => f.includes(filter));

if (files.length === 0) {
    console.error(`No bench files matched${filter ? `: ${filter}` : ''}`);
    process.exit(1);
}

function runFile(file) {
    return new Promise(resolve => {
        const started = Date.now();
        const child = spawn(process.execPath, ['--test', join(BENCH_DIR, file)], {
            cwd: ROOT,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        child.stdout.on('data', d => { out += d; });
        child.stderr.on('data', d => { err += d; });

        const timer = setTimeout(() => {
            child.kill('SIGKILL');
        }, PER_FILE_TIMEOUT_MS);

        child.on('close', code => {
            clearTimeout(timer);
            const ms = Date.now() - started;
            // Parse node:test summary lines. The spec reporter writes them
            // with a leading ℹ and the TAP reporter with a leading #, and which
            // one runs depends on whether stdout is a TTY -- match both, or a
            // failed file reports its status with no reason beside it.
            const pass = /(?:#|ℹ)\s+(?:tests|pass)\s+(\d+)/.exec(out);
            const fail = /(?:#|ℹ)\s+fail\s+(\d+)/.exec(out);
            // Parse each diagnostic once; derive both the display string and
            // the ranking entries from the same match.
            const ranked = [...out.matchAll(/(?:#|ℹ)\s+([^:]+):\s*([\d,]+) cells\/sec/g)]
                .map(m => ({ name: m[1].trim(), cps: Number(m[2].replace(/,/g, '')) }));
            const diags = ranked.map(e => `${e.name}: ${e.cps.toLocaleString()}`).join(', ');
            resolve({
                file,
                code,
                ms,
                timedOut: code === null,
                passCount: pass ? Number(pass[1]) : null,
                failCount: fail ? Number(fail[1]) : 0,
                diags: diags || '',
                ranked,
                tail: (out + err).split('\n').filter(l => l.trim()).slice(-6).join('\n'),
            });
        });
    });
}

(async () => {
    const results = [];
    for (const file of files) {
        process.stdout.write(`\n== ${file} ==\n`);
        const r = await runFile(file);
        results.push(r);
        const status = r.timedOut ? 'HANG' : r.code === 0 ? 'PASS' : 'FAIL';
        console.log(`${status.padEnd(4)} ${file} (${(r.ms / 1000).toFixed(1)}s)` +
            (r.timedOut ? ` -- exceeded ${PER_FILE_TIMEOUT_MS / 1000}s timeout!` : ''));
        // Show why it failed, not just that it did: a file can exit non-zero
        // without the summary line the counters come from (a crash), and a
        // bare "FAIL" is not something anyone can act on.
        if (status !== 'PASS') {
            console.log(r.tail || `(no output; exit code ${r.code})`);
        }
    }

    console.log('\n===== SUMMARY =====');
    let fails = 0;
    for (const r of results) {
        const status = r.timedOut ? 'HANG' : r.code === 0 ? 'PASS' : 'FAIL';
        if (status !== 'PASS') fails++;
        const diag = r.diags ? `  [${r.diags}]` : '';
        console.log(`${status.padEnd(4)} ${r.file} ${(r.ms / 1000).toFixed(1)}s${diag}`);
    }

    // Ranking table: every measured function sorted by cells/sec, slowest
    // first (slowest at top makes regressions visible without scrolling).
    const all = [];
    for (const r of results) {
        for (const entry of r.ranked || []) all.push(entry);
    }
    all.sort((a, b) => a.cps - b.cps);
    if (all.length > 0) {
        console.log('\n===== RANKING (cells/sec, slowest first) =====');
        const width = all.reduce((m, e) => Math.max(m, e.name.length), 0);
        for (const entry of all) {
            const bar = Math.max(1, Math.round(60 * entry.cps / (all[all.length - 1].cps || 1)));
            console.log(`${entry.name.padEnd(width)}  ${entry.cps.toLocaleString().padStart(12)} cells/sec  ${'█'.repeat(bar)}`);
        }
    }

    console.log(`\n${results.length} files, ${fails === 0 ? 'all passed' : fails + ' failed/hung'}`);
    process.exit(fails === 0 ? 0 : 1);
})();
