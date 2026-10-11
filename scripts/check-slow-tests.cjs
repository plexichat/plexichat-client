#!/usr/bin/env node
/**
 * Fail CI when any test in a JUnit XML report exceeds a duration threshold.
 *
 * Reads the JUnit reports produced by the client test jobs -- ``node --test``
 * (``--test-reporter=junit``) for unit tests and Playwright's junit reporter
 * for e2e tests -- and exits non-zero if any testcase took longer than
 * ``--threshold`` seconds, listing every offender with its measured duration
 * so the pipeline log is actionable.
 *
 * The threshold is nominal: it is scaled by the machine factor the unit suite
 * measures for itself (see ``CALIBRATION_TEST`` below), so the verdict turns on
 * the code rather than on how busy the runner was. A unit report whose
 * calibration test is missing is refused (exit 2) instead of judged against a
 * ceiling the gate cannot vouch for.
 *
 * When ``--metrics-out`` is given, a per-job metrics JSON array is written
 * next to the gate verdict. ``scripts/trend-publish.cjs`` merges those
 * snapshots into a ``ci-metrics`` branch history and renders an HTML trend
 * report, so per-job test durations are tracked across pipelines and
 * regressions show over time.
 *
 * Usage:
 *   node scripts/check-slow-tests.cjs [--threshold 5] [--job NAME ...] \
 *       [--metrics-out file.json] report.xml [...]
 *
 * The core logic operates on raw XML text so it can be tested in memory
 * without touching the filesystem.
 */
'use strict';

const fs = require('node:fs');

const DEFAULT_THRESHOLD_SECONDS = 5.0;

// The ceiling below is nominal: a wall clock measures the machine as much as the
// code, and on a contended box the heaviest unit tests here go over 5s with
// nothing having regressed (the local-viewer range paste measures 1.9s while the
// cores are idle and 6.8s while the box is oversubscribed 3x, the full-tree
// module import sweep 1.2s and 7.9s). Per-test exemptions used to paper over
// that, which is a blind spot rather than a fix: the exempt test could double in
// cost and nothing would say so.
//
// Instead the suite carries its own measurement of the machine it just ran on.
// ``tests/unit/ci-calibration.test.mjs`` does a fixed amount of CPU work, so its
// duration in the same report is the box's speed under the same load, and the
// ceiling is scaled by it. A regression still crosses a nominal ceiling (a test
// that got twice as slow does not change the calibration constant); a busy
// machine no longer does.
const CALIBRATION_TEST =
    'tests/unit/ci-calibration.test.mjs::measures this machine so the slow-test gate can tell a slow box from a slow test';

// The calibration test's own duration while the unit suite runs on this box, at
// the pinned 80,000,000 units: 0.316s, 0.363s and 0.362s over three runs, so
// 0.4s sits just above the idle figure and keeps the factor at 1 when nothing
// else is competing. Re-measure this whenever CALIBRATION_ITERATIONS changes.
const CALIBRATION_REFERENCE_SECONDS = 0.4;

// The factor is clamped: below 1 the ceiling is the nominal one, and the cap
// bounds how lax a permanently slow machine may make the gate. It is well above
// what the false reds measured here needed -- the worst was the module import
// sweep at 7.85s on a 4x-oversubscribed box, a factor of 1.6 -- so that a box
// slower than this one is not judged by this one's speed.
const MAX_LOAD_FACTOR = 4;

// Matches a <testcase ...> opening tag (attribute values never contain raw
// '>' in XML -- it is escaped as &gt;), then pulls the standard JUnit
// attributes out of the tag text. Both Node's junit reporter and Playwright's
// emit <testcase name=... classname=... file=... time=...>.
const TESTCASE_TAG = /<testcase\b[^>]*>/g;
const ATTR = (name) => new RegExp(`${name}="([^"]*)"`);

/**
 * A report's file path with the runner's checkout prefix removed, so the same
 * test gets the same id on every machine: CI checks out under ``/builds/...``
 * and a developer's copy lives anywhere, and the metrics trend compares the
 * ``worst_test`` of one pipeline with another's.
 * @param {string} path - The ``file`` attribute of a testcase.
 * @returns {string} A path rooted at ``tests/`` or ``src/`` when it has one.
 */
function relativeTestId(path) {
    const match = /(?:^|[/\\])((?:tests|src)[/\\].*)$/.exec(path);
    return match ? match[1].replace(/\\/g, '/') : path;
}

function scanTests(xml) {
    const tests = [];
    let match;
    TESTCASE_TAG.lastIndex = 0;
    while ((match = TESTCASE_TAG.exec(xml)) !== null) {
        const tag = match[0];
        const timeAttr = ATTR('time').exec(tag);
        const duration = timeAttr ? Number.parseFloat(timeAttr[1]) : NaN;
        const name = (ATTR('name').exec(tag) || [])[1] || '<unnamed>';
        const file = (ATTR('file').exec(tag) || [])[1] || '';
        const classname = (ATTR('classname').exec(tag) || [])[1] || '';
        const testId = file ? `${relativeTestId(file)}::${name}` : `${classname}::${name}`;
        tests.push({ duration: Number.isFinite(duration) ? duration : 0, testId });
    }
    return tests;
}

/**
 * How much slower this box was than the reference, from the calibration test's
 * own duration in the same report.
 * @param {{duration: number, testId: string}[]} tests - Every testcase scanned.
 * @param {string} [calibrationId]
 * @param {number} [reference]
 * @param {number} [maxFactor]
 * @returns {number|null} The factor, or null when the calibration test is absent.
 */
function loadFactor(
    tests,
    calibrationId = CALIBRATION_TEST,
    reference = CALIBRATION_REFERENCE_SECONDS,
    maxFactor = MAX_LOAD_FACTOR,
) {
    const measured = tests.filter((test) => test.testId === calibrationId);
    if (measured.length === 0) return null;
    // The slowest of them: a suite that reports the calibration twice (it does
    // not today) would otherwise be scaled by the luckier run.
    const seconds = Math.max(...measured.map((test) => test.duration));
    const factor = seconds / reference;
    return Number(Math.min(Math.max(factor, 1), maxFactor).toFixed(2));
}

function slowTests(tests, threshold) {
    return tests.filter((test) => test.duration > threshold);
}

function slowTestsFromXml(xml, threshold) {
    return slowTests(scanTests(xml), threshold);
}

function findSlowTests(filePath, threshold) {
    return slowTestsFromXml(fs.readFileSync(filePath, 'utf8'), threshold);
}

/**
 * Aggregate duration metrics from one report (feeds the CI trend).
 * @param {{duration: number, testId: string}[]} tests
 * @param {string} job
 * @param {number} ceiling - The ceiling these tests were held to.
 * @param {number|null} [factor] - The machine factor it was scaled by.
 */
function reportMetricsFromTests(tests, job, ceiling, factor = null) {
    let total = 0;
    let worst = { duration: 0, testId: '' };
    let slowCount = 0;
    for (const test of tests) {
        total += test.duration;
        if (test.duration > worst.duration) worst = test;
        if (test.duration > ceiling) slowCount += 1;
    }
    return {
        job,
        pipeline_id: process.env.CI_PIPELINE_ID || null,
        ref: process.env.CI_COMMIT_REF_NAME || null,
        timestamp: new Date().toISOString(),
        test_count: tests.length,
        total_seconds: Number(total.toFixed(3)),
        worst_test_seconds: Number(worst.duration.toFixed(3)),
        worst_test: worst.testId.slice(0, 300),
        slow_count: slowCount,
        // Recorded so a pipeline whose ceiling was scaled can be read back later:
        // the trend merges metric objects whole, so an extra key is harmless.
        // The run's factor, not this report's: the e2e report carries no
        // calibration test, and the ceiling it was held to is still the scaled
        // one.
        load_factor: factor ?? 1,
    };
}

function jobLabel(index, jobs, filePath) {
    if (index < jobs.length && jobs[index]) return jobs[index];
    if (process.env.CI_JOB_NAME) return process.env.CI_JOB_NAME;
    const base = filePath.split(/[\\/]/).pop() || filePath;
    return base.replace(/\.xml$/i, '');
}

function parseArgs(argv) {
    const files = [];
    const jobs = [];
    let threshold = DEFAULT_THRESHOLD_SECONDS;
    let metricsOut = null;
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--threshold') {
            threshold = Number.parseFloat(argv[i + 1]);
            if (!Number.isFinite(threshold) || threshold < 0) {
                throw new Error('--threshold must be a non-negative number');
            }
            i += 1;
        } else if (argv[i] === '--job') {
            jobs.push(argv[i + 1]);
            i += 1;
        } else if (argv[i] === '--metrics-out') {
            metricsOut = argv[i + 1];
            i += 1;
        } else {
            files.push(argv[i]);
        }
    }
    if (files.length === 0) {
        throw new Error('at least one JUnit XML report path is required');
    }
    return { files, jobs, threshold, metricsOut };
}

function main() {
    let files;
    let jobs;
    let threshold;
    let metricsOut;
    try {
        ({ files, jobs, threshold, metricsOut } = parseArgs(process.argv.slice(2)));
    } catch (error) {
        console.error(`check-slow-tests: ${error.message}`);
        console.error(
            'Usage: node scripts/check-slow-tests.cjs [--threshold 5] [--job NAME ...] ' +
                '[--metrics-out file.json] report.xml [...]',
        );
        process.exit(2);
    }

    // Read every report once, then decide the ceiling from what the reports
    // themselves say about the machine, before judging anything.
    const reports = [];
    for (const [index, file] of files.entries()) {
        try {
            reports.push({
                job: jobLabel(index, jobs, file),
                tests: scanTests(fs.readFileSync(file, 'utf8')),
            });
        } catch (error) {
            console.error(`check-slow-tests: cannot read report ${file}: ${error.message}`);
            process.exit(2);
        }
    }
    const allTests = reports.flatMap((report) => report.tests);

    const factor = loadFactor(allTests);
    if (factor === null && allTests.some((test) => test.testId.startsWith('tests/unit/'))) {
        // The unit suite is being judged but carried no calibration: the gate
        // would have to guess the machine, so it refuses to judge instead of
        // applying a ceiling it cannot vouch for.
        console.error(
            `FAIL: the calibration test is missing from the unit report (${CALIBRATION_TEST}). `
                + 'Restore tests/unit/ci-calibration.test.mjs, or run the gate over the whole '
                + 'unit suite (tests/unit/*.test.mjs), because the ceiling is scaled by the '
                + 'machine it measures.',
        );
        process.exit(2);
    }
    const ceiling = Number((threshold * (factor ?? 1)).toFixed(2));

    const slow = allTests
        .filter((test) => test.duration > ceiling)
        .sort((a, b) => b.duration - a.duration);

    const factorLabel = factor === null || factor === 1 ? '' : ` x${factor} machine factor`;
    for (const { duration, testId } of slow) {
        console.log(`SLOW TEST (${duration.toFixed(2)}s > ${ceiling}s${factorLabel}): ${testId}`);
    }

    // Metrics are written even when the gate trips: a red run's durations are
    // still worth recording (the artifact is uploaded with ``when: always``).
    if (metricsOut) {
        const metrics = reports.map(
            (report) => reportMetricsFromTests(report.tests, report.job, ceiling, factor),
        );
        fs.writeFileSync(metricsOut, `${JSON.stringify(metrics, null, 2)}\n`);
        console.log(`Wrote metrics for ${metrics.length} job(s) to ${metricsOut}`);
    }

    if (slow.length) {
        console.error(
            `FAIL: ${slow.length} test(s) over the ${ceiling}s ceiling${factorLabel} — worst: ${slow[0].duration.toFixed(2)}s`,
        );
        process.exit(1);
    }

    console.log(`OK: no test exceeded the ${ceiling}s ceiling${factorLabel}`);
}

module.exports = {
    CALIBRATION_TEST,
    CALIBRATION_REFERENCE_SECONDS,
    MAX_LOAD_FACTOR,
    scanTests,
    relativeTestId,
    loadFactor,
    slowTests,
    slowTestsFromXml,
    findSlowTests,
    reportMetricsFromTests,
};

if (require.main === module) {
    main();
}
