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

test('the unit job bounds test-file concurrency so it cannot oversubscribe the runner', () => {
    // The heavy unit files mount a DOM and a sqlite database in webassembly.
    // Node's default (one file per core) runs far more of them at once than the
    // runner -- which is also serving this GitLab -- can feed, and the measured
    // cost is 6-8x on the inflated tests while the gate's CPU calibration moves
    // only ~1.5x. A ceiling scaled by that probe cannot absorb the difference,
    // so the bound is what keeps the gate judging the code. Without it the
    // suite reds test:unit on a busy runner, which is what pipelines #2018 and
    // #2020 did.
    const unit = jobLines('test:unit').join('\n');
    const bound = /--test-concurrency=(\d+)/.exec(unit);
    assert.ok(
        bound,
        'test:unit must pin --test-concurrency: node\'s default spawns one test file per '
            + 'core, which oversubscribes a shared runner and inflates the heavy tests',
    );
    const concurrency = Number(bound[1]);
    assert.ok(
        concurrency >= 2 && concurrency <= 8,
        `--test-concurrency=${concurrency} is outside the range the suite was measured in: `
            + 'at 2-4 concurrent files the heavy tests stay near their idle times, and at 12 '
            + 'they no longer do',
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
