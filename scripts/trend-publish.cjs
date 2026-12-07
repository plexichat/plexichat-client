#!/usr/bin/env node
/**
 * Accumulate per-job test-duration metrics and render an HTML trend report.
 *
 * The ``performance:no_slow_tests`` job emits ``test-durations.json`` (one
 * metrics object per job) as a pipeline artifact. This script merges those
 * snapshots into a JSONL history committed to the ``ci-metrics`` branch and
 * renders ``index.html`` on that branch, so per-job test durations trend
 * across pipelines and regressions show over time.
 *
 * Usage:
 *   node scripts/trend-publish.cjs merge --metrics test-durations.json \
 *       --history ci-metrics.jsonl --out ci-metrics.jsonl
 *
 *   node scripts/trend-publish.cjs render --history ci-metrics.jsonl \
 *       --out index.html --project "$CI_PROJECT_PATH" --gate 5.0
 *
 * Node stdlib only, so the CI job needs just node + git.
 */
'use strict';

const fs = require('node:fs');

const MAX_RUNS_PER_JOB = 200;
const DISPLAY_RUNS_PER_JOB = 50;

const CSS = `
:root {
  --bg: #0d1117; --panel: #161b22; --border: #30363d;
  --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff;
  --red: #f85149; --green: #3fb950; --amber: #d29922;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text);
  font: 14px/1.5 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 32px 20px 64px; }
h1 { margin: 0 0 4px; font-size: 24px; }
.subtitle { color: var(--muted); margin: 0 0 24px; }
.chips { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 28px; }
.chip { background: var(--panel); border: 1px solid var(--border);
  border-radius: 999px; padding: 4px 12px; color: var(--muted); font-size: 12px; }
section { margin-bottom: 36px; }
h2 { font-size: 18px; margin: 0 0 4px; }
.job-note { color: var(--muted); font-size: 12px; margin: 0 0 12px; }
table { width: 100%; border-collapse: collapse; background: var(--panel);
  border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--border);
  font-variant-numeric: tabular-nums; white-space: nowrap; }
th { color: var(--muted); font-weight: 600; font-size: 12px;
  background: rgba(255,255,255,0.02); }
tr:last-child td { border-bottom: none; }
td.name { max-width: 380px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar { position: relative; min-width: 120px; height: 16px; background: rgba(255,255,255,0.06);
  border-radius: 4px; overflow: hidden; }
.bar i { position: absolute; inset: 0 auto 0 0; background: var(--accent); border-radius: 4px; }
.bar span { position: relative; z-index: 1; font-size: 11px; padding: 0 6px; }
.up { color: var(--red); } .down { color: var(--green); } .flat { color: var(--muted); }
.bad { color: var(--red); font-weight: 600; }
.warn { color: var(--amber); }
footer { color: var(--muted); font-size: 12px; margin-top: 24px; }
a { color: var(--accent); text-decoration: none; }
`;

function toFloat(value, fallback = 0) {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : fallback;
}

function toInt(value, fallback = 0) {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? n : fallback;
}

function dedupeKey(entry) {
    const job = String((entry && entry.job) || 'unknown');
    const pipelineId = entry && entry.pipeline_id;
    // CI snapshots use pipeline_id for uniqueness; local runs (no pipeline_id)
    // fall back to the millisecond-precision timestamp to avoid collapsing.
    return pipelineId ? `${job}|${pipelineId}` : `${job}|${(entry && entry.timestamp) || 'no-timestamp'}`;
}

function loadEntries(path) {
    if (!fs.existsSync(path)) return [];
    const entries = [];
    for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
            const entry = JSON.parse(trimmed);
            // Only keep well-formed objects; skip scalars, arrays, and null.
            if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
                entries.push(entry);
            }
        } catch {
            // skip malformed lines
        }
    }
    return entries;
}

function writeEntries(path, entries) {
    const lines = entries.map((entry) => JSON.stringify(entry)).join('\n');
    fs.writeFileSync(path, `${lines}${lines ? '\n' : ''}`);
}

function merge(metricsPath, historyPath, outPath) {
    const entries = loadEntries(historyPath);
    const seen = new Set(entries.map(dedupeKey));

    // Tolerant merge: a missing or unparseable metrics artifact (e.g. the
    // performance job was interrupted) must not fail the trend job.
    if (!fs.existsSync(metricsPath)) {
        console.warn(`trend: metrics file ${metricsPath} missing; skipping merge`);
        return 0;
    }
    let snapshot;
    try {
        snapshot = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
    } catch (error) {
        console.warn(`trend: cannot read metrics ${metricsPath}: ${error.message}; skipping merge`);
        return 0;
    }
    const newEntries = Array.isArray(snapshot) ? snapshot : [snapshot];

    let added = 0;
    for (const entry of newEntries) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const key = dedupeKey(entry);
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push(entry);
        added += 1;
    }

    // Cap per job (keeping the newest runs) so the history cannot grow unbounded.
    const perJob = new Map();
    for (const entry of entries) {
        const job = String((entry && entry.job) || 'unknown');
        if (!perJob.has(job)) perJob.set(job, []);
        perJob.get(job).push(entry);
    }
    const capped = [];
    for (const jobEntries of perJob.values()) {
        capped.push(...jobEntries.slice(-MAX_RUNS_PER_JOB));
    }

    writeEntries(outPath, capped);
    console.log(
        `trend: merged ${added} new metric(s) into ${outPath} ` +
            `(${capped.length} entries across ${perJob.size} job(s))`,
    );
    return 0;
}

function fmtSeconds(value) {
    const seconds = toFloat(value, NaN);
    if (!Number.isFinite(seconds)) return '\u2014';
    return seconds >= 100 ? `${seconds.toLocaleString('en-US')}s` : `${seconds.toFixed(1)}s`;
}

function fmtDelta(current, previous) {
    if (previous === null || previous === undefined) return '\u2014';
    const diff = current - previous;
    if (Math.abs(diff) < 0.05) return '<span class="flat">0.0s</span>';
    const sign = diff > 0 ? '+' : '\u2212';
    const cls = diff > 0 ? 'up' : 'down';
    return `<span class="${cls}">${sign}${Math.abs(diff).toFixed(1)}s</span>`;
}

function htmlEscape(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}

function pipelineLink(entry, project, baseUrl) {
    const pipelineId = String((entry && entry.pipeline_id) || '');
    const ref = String((entry && entry.ref) || '');
    if (pipelineId && project && baseUrl) {
        return `<a href="${htmlEscape(`${baseUrl}/${project}/-/pipelines/${pipelineId}`)}">${htmlEscape(pipelineId)}</a>`;
    }
    return htmlEscape(pipelineId || ref || '\u2014');
}

function renderTable(jobEntries, gate, project, baseUrl, label = 'Test duration trends') {
    const rows = [...jobEntries.slice(-DISPLAY_RUNS_PER_JOB)].reverse();
    // Each run records the ceiling it was judged by, and the jobs are not held
    // to the same one: colouring an e2e run's 11s worst test against the unit
    // job's 5s would call a passing run slow. ``gate`` is the fallback for
    // history recorded before the ceiling was written down.
    const ceilingOf = (entry) => toFloat(entry && entry.ceiling_seconds, gate);
    if (rows.length === 0) {
        return '<table aria-label="' + label + '"><thead><tr><th scope="col">No data</th></tr></thead><tbody><tr><td>\u2014</td></tr></tbody></table>';
    }
    const maxTotal = Math.max(...rows.map((e) => toFloat(e && e.total_seconds)), 1.0);

    const parts = [
        '<table aria-label="' + label + '"><thead><tr>',
        '<th scope="col">Run</th><th scope="col">Pipeline</th><th scope="col">Total time</th><th scope="col">vs prev</th>',
        '<th scope="col">Worst test</th><th scope="col">Tests</th><th scope="col">Slow (&gt; ceiling)</th>',
        '</tr></thead><tbody>',
    ];
    rows.forEach((entry, index) => {
        const total = toFloat((entry && entry.total_seconds));
        const worstSeconds = toFloat((entry && entry.worst_test_seconds));
        const worstTest = String((entry && entry.worst_test) || '');
        const width = Math.min(100, (total / maxTotal) * 100);
        const ceiling = ceilingOf(entry);
        const worstCls = worstSeconds >= ceiling ? 'bad' : worstSeconds >= ceiling * 0.8 ? 'warn' : '';
        let worstCell = '\u2014';
        if (worstTest) {
            const label = worstTest.length <= 70 ? worstTest : `${worstTest.slice(0, 67)}\u2026`;
            worstCell =
                `<span class="${worstCls}">${fmtSeconds(worstSeconds)}</span>` +
                ` <span class="name" title="${htmlEscape(worstTest)}">${htmlEscape(label)}</span>`;
        }
        const previous = index + 1 < rows.length ? toFloat((rows[index + 1] && rows[index + 1].total_seconds)) : null;
        parts.push(
            '<tr>' +
                `<td>${rows.length - index}</td>` +
                `<td>${pipelineLink(entry, project, baseUrl)}</td>` +
                `<td><div class="bar"><i style="width:${width.toFixed(1)}%"></i>` +
                `<span>${fmtSeconds(total)}</span></div></td>` +
                `<td>${fmtDelta(total, previous)}</td>` +
                `<td>${worstCell}</td>` +
                `<td>${toInt((entry && entry.test_count))}</td>` +
                `<td>${toInt((entry && entry.slow_count))}</td>` +
                '</tr>',
        );
    });
    parts.push('</tbody></table>');
    return parts.join('');
}

function render(historyPath, outPath, gate, project, baseUrl) {
    const entries = loadEntries(historyPath);
    const jobs = [];
    const perJob = new Map();
    for (const entry of entries) {
        const job = String((entry && entry.job) || 'unknown');
        if (!perJob.has(job)) {
            jobs.push(job);
            perJob.set(job, []);
        }
        perJob.get(job).push(entry);
    }

    const sections = jobs.map((job) => {
        const jobEntries = perJob.get(job);
        const latest = jobEntries[jobEntries.length - 1];
        const total = toFloat((latest && latest.total_seconds));
        const worst = toFloat((latest && latest.worst_test_seconds));
        const note =
            `${jobEntries.length} runs tracked \u00b7 latest ${fmtSeconds(total)} total, ` +
            `worst test ${fmtSeconds(worst)}`;
        return (
            `<section><h2>${htmlEscape(job)}</h2>` +
            `<p class="job-note">${htmlEscape(note)}</p>` +
            `${renderTable(jobEntries, gate, project, baseUrl, htmlEscape(job) + ' test duration history')}</section>`
        );
    });

    const now = new Date().toISOString();
    // The runs carry the ceiling they were judged by (one per job, so a single
    // --gate is not the rule anymore); name them, and fall back to --gate for
    // history recorded before the ceiling was written down.
    const ceilings = [...new Set(entries
        .map((entry) => toFloat(entry && entry.ceiling_seconds, NaN))
        .filter((value) => Number.isFinite(value)))]
        .sort((a, b) => a - b);
    const gateNote = ceilings.length
        ? `ceilings recorded per run: ${ceilings.map((value) => `${value}s`).join(', ')}`
        : `gate threshold ${gate}s`;
    const generated =
        `Generated ${htmlEscape(now)} \u00b7 ${entries.length} job-run(s) recorded \u00b7 ` +
        htmlEscape(gateNote);

    const page =
        '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>Test Duration Trends</title><style>' +
        CSS +
        '</style></head><body><main>' +
        '<h1>Test Duration Trends</h1>' +
        `<p class="subtitle">${htmlEscape(project || '')}</p>` +
        `<div class="chips"><span class="chip">${htmlEscape(generated)}</span></div>` +
        sections.join('') +
        '<footer>History is stored on the <code>ci-metrics</code> branch as ' +
        '<code>ci-metrics.jsonl</code> (machine-readable) with this report as ' +
        '<code>index.html</code>.</footer>' +
        '</main></body></html>';
    fs.writeFileSync(outPath, page);
    console.log(`trend: rendered ${outPath} (${jobs.length} job(s), ${entries.length} run(s))`);
    return 0;
}

function main() {
    const args = process.argv.slice(2);
    if (args.length < 2) {
        console.error('Usage: node scripts/trend-publish.cjs <merge|render> [options...]');
        process.exit(2);
    }
    const command = args[0];
    const rest = args.slice(1);

    const options = {};
    for (let i = 0; i < rest.length; i += 1) {
        if (rest[i].startsWith('--')) {
            options[rest[i].slice(2)] = rest[i + 1];
            i += 1;
        }
    }

    if (command === 'merge') {
        if (!options.metrics) {
            console.error('merge requires --metrics <file>');
            process.exit(2);
        }
        return merge(
            options.metrics,
            options.history || 'ci-metrics.jsonl',
            options.out || 'ci-metrics.jsonl',
        );
    }
    if (command === 'render') {
        return render(
            options.history || 'ci-metrics.jsonl',
            options.out || 'index.html',
            Number.parseFloat(options.gate) || 5.0,
            options.project || process.env.CI_PROJECT_PATH || '',
            options['base-url'] || process.env.CI_SERVER_URL || '',
        );
    }
    console.error(`Unknown command: ${command}`);
    process.exit(2);
    return 2;
}

module.exports = { merge, render, loadEntries, dedupeKey };

if (require.main === module) {
    process.exitCode = main();
}
