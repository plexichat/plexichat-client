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
 *   node scripts/bench.cjs --junit test-results/bench-junit.xml
 *
 * ``--junit`` writes one merged report of every file's per-function cases for
 * the slow-test gate (``performance:no_slow_tests``), which reads one report per
 * job the way the unit and e2e jobs emit one report each. The runner's own
 * stdout stays the source of the pass/fail summary, the cells/sec diagnostics
 * and the ranking table.
 *
 * Exit code is 1 when any file fails, hangs, or exceeds its budget.
 */

const { spawn } = require('node:child_process');
const { mkdirSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const ROOT = join(__dirname, '..');
const BENCH_DIR = join(ROOT, 'tests', 'bench');
const PER_FILE_TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MS || 300_000);

/**
 * The command line: an optional file filter and an optional merged report.
 * @param {string[]} argv - Arguments after the script name.
 * @returns {{filter: string|null, junit: string|null}}
 */
function parseArgs(argv) {
    let filter = null;
    let junit = null;
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--junit') {
            junit = argv[i + 1];
            if (!junit) throw new Error('--junit needs a path');
            i += 1;
        } else if (filter === null) {
            filter = argv[i];
        } else {
            throw new Error(`unexpected argument: ${argv[i]}`);
        }
    }
    return { filter, junit };
}

let options;
try {
    options = parseArgs(process.argv.slice(2));
} catch (error) {
    console.error(`bench: ${error.message}`);
    console.error('Usage: node scripts/bench.cjs [filter] [--junit report.xml]');
    process.exit(2);
}

// Each file's own report lands here first; they are merged once every file has
// run, because the gate reads one report per job.
const partsDir = options.junit ? `${options.junit}.parts` : null;
if (partsDir) mkdirSync(partsDir, { recursive: true });

let files = readdirSync(BENCH_DIR).filter(f => f.endsWith('.bench.mjs')).sort();
if (options.filter) files = files.filter(f => f.includes(options.filter));

if (files.length === 0) {
    console.error(`No bench files matched${options.filter ? `: ${options.filter}` : ''}`);
    process.exit(1);
}

function runFile(file) {
    return new Promise(resolve => {
        const started = Date.now();
        // Both reporters are named: ``--test-reporter=junit`` alone would send
        // the default reporter's output away from stdout, and the summary and
        // diagnostics below are parsed from it.
        const part = partsDir ? join(partsDir, `${file}.xml`) : null;
        const reporterArgs = part
            ? [
                '--test-reporter=spec', '--test-reporter-destination=stdout',
                '--test-reporter=junit', `--test-reporter-destination=${part}`,
            ]
            : [];
        const child = spawn(process.execPath, ['--test', ...reporterArgs, join(BENCH_DIR, file)], {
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
                part,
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

/**
 * Merge the per-file JUnit reports into one for the slow-test gate.
 *
 * One process per file is what keeps a pathological function (or a hang) from
 * stalling the rest of the suite, but it is also one report per process. The
 * cases are spliced under a ``<testsuite>`` per file, which is the shape
 * ``node --test`` writes when one process runs several files, so the gate's
 * scanner sees each function as its own case with its own duration.
 *
 * A file killed at its timeout (or one that crashed) leaves no report at all;
 * it gets a placeholder failing case, because a file that produced no cases
 * must not read as coverage in a report the gate passes.
 *
 * @param {{file: string, part: string|null}[]} results
 * @param {string} outPath
 * @returns {{files: number, cases: number}} How much was written.
 */
function mergeJunit(results, outPath) {
    const suites = [];
    let cases = 0;
    let merged = 0;
    for (const result of results) {
        let body = null;
        if (result.part) {
            try {
                const xml = readFileSync(result.part, 'utf8');
                const open = /<testsuites[^>]*>/.exec(xml);
                const close = xml.lastIndexOf('</testsuites>');
                if (open && close > open.index + open[0].length) {
                    body = xml.slice(open.index + open[0].length, close).trim();
                }
            } catch {
                body = null;
            }
        }
        if (body === null || body === '') {
            suites.push(
                `<testsuite name="${result.file}" tests="1" failures="1">`
                    + `<testcase name="bench file produced no report" time="0" classname="test" file="tests/bench/${result.file}">`
                    + '<failure message="the file was killed at its per-file timeout or crashed before writing its report"/>'
                    + '</testcase></testsuite>',
            );
            cases += 1;
            continue;
        }
        const count = (body.match(/<testcase\b/g) || []).length;
        cases += count;
        merged += 1;
        suites.push(`<testsuite name="${result.file}" tests="${count}">${body}</testsuite>`);
    }
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(
        outPath,
        `<?xml version="1.0" encoding="utf-8"?>\n<testsuites>\n${suites.join('\n')}\n</testsuites>\n`,
    );
    return { files: merged, cases };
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

    if (options.junit) {
        const { files: reported, cases } = mergeJunit(results, options.junit);
        console.log(
            `\nWrote ${cases} bench case(s) from ${reported} of ${results.length} file(s) to ${options.junit}`,
        );
    }

    console.log(`\n${results.length} files, ${fails === 0 ? 'all passed' : fails + ' failed/hung'}`);
    process.exit(fails === 0 ? 0 : 1);
})();
