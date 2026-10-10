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

// Matches a <testcase ...> opening tag (attribute values never contain raw
// '>' in XML -- it is escaped as &gt;), then pulls the standard JUnit
// attributes out of the tag text. Both Node's junit reporter and Playwright's
// emit <testcase name=... classname=... file=... time=...>.
const TESTCASE_TAG = /<testcase\b[^>]*>/g;
const ATTR = (name) => new RegExp(`${name}="([^"]*)"`);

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
        const testId = file ? `${file}::${name}` : `${classname}::${name}`;
        tests.push({ duration: Number.isFinite(duration) ? duration : 0, testId });
    }
    return tests;
}

function slowTestsFromXml(xml, threshold) {
    return scanTests(xml).filter((test) => test.duration > threshold);
}

function findSlowTests(filePath, threshold) {
    return slowTestsFromXml(fs.readFileSync(filePath, 'utf8'), threshold);
}

function reportMetricsFromTests(tests, job, threshold) {
    let total = 0;
    let worst = { duration: 0, testId: '' };
    let slowCount = 0;
    for (const test of tests) {
        total += test.duration;
        if (test.duration > worst.duration) worst = test;
        if (test.duration > threshold) slowCount += 1;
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

    const slow = [];
    const metrics = [];
    for (const [index, file] of files.entries()) {
        try {
            // Read each report exactly once and share the parsed tests between
            // the slow-test scan and the metrics pass.
            const tests = scanTests(fs.readFileSync(file, 'utf8'));
            slow.push(...tests.filter((test) => test.duration > threshold));
            if (metricsOut) {
                metrics.push(reportMetricsFromTests(tests, jobLabel(index, jobs, file), threshold));
            }
        } catch (error) {
            console.error(`check-slow-tests: cannot read report ${file}: ${error.message}`);
            process.exit(2);
        }
    }
    slow.sort((a, b) => b.duration - a.duration);

    for (const { duration, testId } of slow) {
        console.log(`SLOW TEST (${duration.toFixed(2)}s > ${threshold}s): ${testId}`);
    }

    // Metrics are written even when the gate trips: a red run's durations are
    // still worth recording (the artifact is uploaded with ``when: always``).
    if (metricsOut) {
        fs.writeFileSync(metricsOut, `${JSON.stringify(metrics, null, 2)}\n`);
        console.log(`Wrote metrics for ${metrics.length} job(s) to ${metricsOut}`);
    }

    if (slow.length) {
        console.error(
            `FAIL: ${slow.length} test(s) slower than ${threshold}s (worst: ${slow[0].duration.toFixed(2)}s)`,
        );
        process.exit(1);
    }

    console.log(`OK: no test exceeded ${threshold}s`);
}

module.exports = { scanTests, slowTestsFromXml, findSlowTests, reportMetricsFromTests };

if (require.main === module) {
    main();
}
