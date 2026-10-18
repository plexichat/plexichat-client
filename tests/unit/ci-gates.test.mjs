/**
 * Guards for the pipeline's own gates: which jobs are allowed to fail, and
 * whether the slow-test gate is actually handed the reports the test jobs
 * write.
 *
 * The CI file is read as text rather than parsed, so this needs no YAML
 * dependency. Each assertion stands for a failure that was live in this
 * repository at some point:
 *
 *   - ``lint:pre-commit`` (whose hooks include detect-secrets) and
 *     ``security:secret_detection`` both carried ``allow_failure: true``, so
 *     neither the lint gate nor either secret scanner could fail a pipeline;
 *   - ``performance:no_slow_tests`` was handed reports and ceilings for two of
 *     the four jobs that run tests, and the two it was missing are the ones
 *     running the heaviest tests;
 *   - ``test:unit`` let node start one test file per core, which oversubscribed
 *     the runner and inflated the heavy webassembly/DOM tests 6-8x, so the
 *     performance gate reds the pipeline for the machine rather than the code.
 *
 * Run with: node --test tests/unit/ci-gates.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CI_PATH = path.resolve(HERE, '..', '..', '.gitlab-ci.yml');
const CI = fs.readFileSync(CI_PATH, 'utf8');
const GATE_JOB = 'performance:no_slow_tests';

/**
 * The lines of one top-level job, without the job header.
 * @param {string} job - A top-level key, e.g. ``lint:pre-commit``.
 * @returns {string[]} The job's lines.
 */
function jobLines(job) {
    const lines = CI.split('\n');
    const start = lines.findIndex((line) => line.startsWith(`${job}:`));
    assert.notEqual(start, -1, `${job} is not a job in .gitlab-ci.yml`);
    const body = [];
    for (const line of lines.slice(start + 1)) {
        if (line.trim() !== '' && !line.startsWith(' ') && !line.startsWith('\t')) break;
        body.push(line);
    }
    return body;
}

/** Every top-level job name in the CI file. */
function jobNames() {
    return CI.split('\n')
        .filter((line) => /^[A-Za-z0-9_.:-]+:$/.test(line))
        .map((line) => line.slice(0, -1));
}

test('the gate jobs are not allowed to fail', () => {
    // Each of these decides whether a change merges: the lint gate and both
    // secret scanners, the test jobs, and the performance gate itself.
    const mustBlock = [
        'lint:pre-commit',
        'security:secret_detection',
        'security:npm_audit',
        'security:license_audit',
        'test:unit',
        'test:e2e',
        'test:formula_parity',
        'test:bench',
        GATE_JOB,
    ];
    for (const job of mustBlock) {
        const advisory = jobLines(job).filter((line) => /allow_failure\s*:\s*true/.test(line));
        assert.deepEqual(advisory, [], `${job} may not be an advisory check`);
    }
});

test('the unit job bounds test-file concurrency by the container CPU budget', () => {
    // One test file per visible core oversubscribes a quota-limited container:
    // node's availableParallelism() reports the host's cores, not the budget
    // the job may use, and the heavy files each mount a DOM and a sqlite
    // database, so the per-test wall clock pays for the overlap. Measured on
    // one image and one box: with a 2-CPU budget the range-paste test runs
    // 3.60s at four concurrent files and 1.66s at two. The gate's CPU
    // calibration test cannot see that inflation, so it reds test:unit on such
    // a runner -- which is what pipelines #2018/#2020 did.
    //
    // The cap came down from four for the same reason: pipelines #2048/#2049
    // measured the range-paste test at 5.93s and 7.60s on the runner while the
    // calibration stood at 1.34, and #2049 redded on it; the same test is 1.93s
    // in-suite at two concurrent files and 0.83s run on its own.
    const unit = jobLines('test:unit').join('\n');
    assert.match(
        unit,
        /\/sys\/fs\/cgroup\/cpu\.max/,
        'test:unit must read the cgroup CPU budget: node\'s default starts one test file '
            + 'per visible core, which oversubscribes a quota-limited container',
    );
    assert.match(unit, /cfs_quota_us/, 'and the cgroup v1 budget, for a host that uses it');
    assert.match(
        unit,
        /--test-concurrency="\$BUDGET"/,
        'the suite must be run with the budget that was computed, not a literal',
    );
    assert.match(
        unit,
        /BUDGET" -gt 2 \]; then BUDGET=2/,
        'the budget is capped at two concurrent files: each extra co-resident DOM and sqlite '
            + 'fixture inflates the per-test wall clock, and a CPU-scaled ceiling cannot see it',
    );
});

test('the slow-test gate judges every report a job publishes', () => {
    const gate = jobLines(GATE_JOB)
        .map((line) => line.trim())
        .find((line) => line.startsWith('- node scripts/check-slow-tests.cjs'));
    assert.ok(gate, 'the performance job does not run the gate');

    const jobs = [...gate.matchAll(/--job\s+([^\s=]+)/g)].map((match) => match[1]);
    const reports = gate.split(/\s+/).filter((word) => word.endsWith('.xml'));

    assert.equal(jobs.length, reports.length, 'every ceiling is paired with one report');
    assert.equal(new Set(jobs).size, jobs.length, 'a job may not be judged twice');
    assert.ok(jobs.length >= 4, 'the two heaviest test jobs were both missing here');
    assert.ok(jobs.includes('test:bench') && jobs.includes('test:formula_parity'));

    const needs = jobLines(GATE_JOB).join('\n');
    for (const job of jobs) {
        assert.ok(jobNames().includes(job), `${job} is not a job in this pipeline`);
        assert.ok(needs.includes(`- ${job}`), `${GATE_JOB} must need ${job}`);
    }

    // Each report has to be produced somewhere other than the gate that reads
    // it, or ``needs`` has nothing to deliver.
    const withoutGate = CI.slice(0, CI.indexOf(`${GATE_JOB}:`));
    for (const report of reports) {
        const name = path.basename(report);
        assert.ok(
            withoutGate.includes(name) || withoutGate.includes(report),
            `${report} is read by the gate but no job publishes it`,
        );
    }
});
