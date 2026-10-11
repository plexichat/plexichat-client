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

// Per-test budgets for the few tests whose wall clock is set by how much CPU the
// runner has left rather than by the code under test: each copies, pastes or
// re-imports tens of thousands of cells (or the entire module tree), and
// ``node --test`` runs whole files in parallel, so on a shared or busy machine
// the same test measures two to three times its idle time and trips a fixed 5s
// ceiling that nothing in the repository has regressed.
//
// Measured on a 4-core box, the range paste runs 2.8s inside the full suite,
// 5.5s with every core oversubscribed 2x, and 8.6s while a build command shares
// the machine -- so a fixed ceiling there gates the runner, not the code. The
// alternatives are worse: raising the threshold for every test would stop it
// catching a genuinely slow new one, and deleting these would drop checks that
// prove a real contract. The budget still catches a multi-fold regression; what
// it cannot catch is a 2x one, because contention alone moves them by more.
//
// The registry is enforced against the reports: an id that appears in none of
// them fails the run, so an entry cannot rot silently after a rename. This
// mirrors the enforced-registry convention of the server repository's
// ci-tooling/check_slow_tests.py.
const SLOW_TEST_BUDGETS = {
    'tests/unit/local-viewer-range.test.mjs::copy of a multi-cell range pastes types and formulas at the target': {
        seconds: 10,
        reason: 'pastes a 100k-cell range: 2.8s idle, 5.5s at 2x oversubscription',
    },
    'tests/unit/local-viewer-range.test.mjs::a single copied cell pasted over a range fills the whole selection': {
        seconds: 10,
        reason: 'fills a 100k-cell selection: 1.6s idle, 3.5s at 2x oversubscription',
    },
    'tests/unit/local-viewer-clipboard.test.mjs::Ctrl+C copies and Ctrl+V pastes a cell into another cell': {
        seconds: 10,
        reason: 'round-trips a 100k-cell clipboard: 1.5s idle, 4.3s at 2x oversubscription',
    },
    'tests/unit/module-import-safety.test.mjs::every client module imports in a browser-like environment': {
        seconds: 10,
        reason: 'cold full-tree import sweep under happy-dom: 0.6s alone, 5.7s under load',
    },
};

// Matches a <testcase ...> opening tag (attribute values never contain raw
// '>' in XML -- it is escaped as &gt;), then pulls the standard JUnit
// attributes out of the tag text. Both Node's junit reporter and Playwright's
// emit <testcase name=... classname=... file=... time=...>.
const TESTCASE_TAG = /<testcase\b[^>]*>/g;
const ATTR = (name) => new RegExp(`${name}="([^"]*)"`);

/**
 * A report's file path with the runner's checkout prefix removed, so the same
 * test has the same id on every machine (CI checks out under /builds/..., a
 * developer's copy lives anywhere) and a registered budget can match it.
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
 * The ceiling one test is held to: its registered budget, else the threshold
 * every other test gets.
 * @param {string} testId
 * @param {number} threshold
 * @param {Object} [budgets]
 * @returns {number} Seconds.
 */
function effectiveThreshold(testId, threshold, budgets = SLOW_TEST_BUDGETS) {
    const entry = budgets[testId];
    return entry ? entry.seconds : threshold;
}

/**
 * Registered ids that appear in none of the reports: a budget that matched no
 * test is a rename someone forgot, not an exemption.
 * @param {Set<string>} seenIds
 * @param {Object} [budgets]
 * @returns {string[]} Sorted ids.
 */
function staleBudgets(seenIds, budgets = SLOW_TEST_BUDGETS) {
    return Object.keys(budgets).filter((testId) => !seenIds.has(testId)).sort();
}

function slowTests(tests, threshold, budgets = SLOW_TEST_BUDGETS) {
    return tests.filter((test) => test.duration > effectiveThreshold(test.testId, threshold, budgets));
}

function slowTestsFromXml(xml, threshold, budgets = SLOW_TEST_BUDGETS) {
    return slowTests(scanTests(xml), threshold, budgets);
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
        if (test.duration > effectiveThreshold(test.testId, threshold)) slowCount += 1;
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
    const seen = new Set();
    for (const [index, file] of files.entries()) {
        try {
            // Read each report exactly once and share the parsed tests between
            // the slow-test scan, the stale-budget check and the metrics pass.
            const tests = scanTests(fs.readFileSync(file, 'utf8'));
            for (const test of tests) seen.add(test.testId);
            slow.push(...slowTests(tests, threshold));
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
        const ceiling = effectiveThreshold(testId, threshold);
        const ceilingLabel = ceiling === threshold ? `${threshold}s` : `${ceiling}s budget`;
        console.log(`SLOW TEST (${duration.toFixed(2)}s > ${ceilingLabel}): ${testId}`);
    }

    // Metrics are written even when the gate trips: a red run's durations are
    // still worth recording (the artifact is uploaded with ``when: always``).
    if (metricsOut) {
        fs.writeFileSync(metricsOut, `${JSON.stringify(metrics, null, 2)}\n`);
        console.log(`Wrote metrics for ${metrics.length} job(s) to ${metricsOut}`);
    }

    // A rotted exemption is a gate that no longer checks what it claims to, so
    // it fails the run even when no test is slow -- and with its own exit code,
    // because this is the gate being unable to judge rather than a slow test.
    const stale = staleBudgets(seen);
    if (stale.length) {
        console.error(
            `FAIL: ${stale.length} registered slow-test budget(s) matched no test in the reports; `
                + 'update the id (the test was renamed) or drop the entry:',
        );
        for (const testId of stale) {
            console.error(`  ${testId}`);
        }
        process.exit(2);
    }

    // Say which ceilings were really applied: with budgets in play, "no test
    // exceeded 5s" is not what the gate just checked.
    const budgeted = seen.size ? Object.keys(SLOW_TEST_BUDGETS).filter((id) => seen.has(id)).length : 0;
    const ceilings = budgeted ? `${threshold}s, or the documented budget of ${budgeted} test(s)` : `${threshold}s`;

    if (slow.length) {
        console.error(
            `FAIL: ${slow.length} test(s) over their ceiling (${ceilings}) — worst: ${slow[0].duration.toFixed(2)}s`,
        );
        process.exit(1);
    }

    console.log(`OK: no test exceeded its ceiling (${ceilings})`);
}

module.exports = {
    SLOW_TEST_BUDGETS,
    scanTests,
    relativeTestId,
    effectiveThreshold,
    staleBudgets,
    slowTests,
    slowTestsFromXml,
    findSlowTests,
    reportMetricsFromTests,
};

if (require.main === module) {
    main();
}
