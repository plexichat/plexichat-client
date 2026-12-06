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
 * measures for itself (see ``CALIBRATION_TEST_NAME`` below), so the verdict turns
 * on the code rather than on how busy the runner was. A unit report whose
 * calibration test is missing is refused (exit 2) instead of judged against a
 * ceiling the gate cannot vouch for. So is a report it cannot measure at all:
 * one with no testcases, or one whose testcases carry no readable ``time``.
 * "Every test was fast" is not a verdict an empty or unmeasured report earns.
 *
 * The calibration is located by the test's *name*, not by a file-qualified id:
 * node:22-slim -- the image the test jobs run on -- writes each testcase as
 * ``<testcase name time classname="test"/>`` with no ``file`` attribute at all,
 * while newer Node (24, what a developer runs) adds the file path. An id built
 * from the file therefore matched on a laptop and matched nothing on the runner,
 * which is how this gate once spent its whole life judging CI against the raw
 * nominal ceiling with the scaling silently switched off.
 *
 * One threshold does not fit every job: an e2e test starts a browser, a page and
 * a server per case, so the ceiling tight enough to catch a unit test
 * regression would fail the e2e job for being e2e. A ``--job`` may therefore
 * carry its own nominal ceiling, ``--job test:e2e=20``; a job named without one
 * is held to ``--threshold``. When the jobs are held to different ceilings, the
 * verdict names the job each ceiling belongs to. ``--job`` and ``--load-log``
 * are paired with the reports positionally, so a surplus entry is a usage error
 * (exit 2) instead of a silently dropped ceiling or sample; a short list is
 * allowed, and the reports after it fall back to ``CI_JOB_NAME``/
 * ``--threshold``.
 *
 * A report is also refused when it holds testcases but every one of them was
 * skipped: an empty report is not the only way to measure nothing, and a suite
 * where every test skipped has still said nothing about its duration.
 *
 * A calibration test only measures the slice of the machine it ran in, and on a
 * shared runner the slice it missed is the other repository's pipeline: #2071
 * took the range-paste unit test from 1.9s to 8.5s while the unit calibration
 * read x1.43, and #2065 took e2e tests from 10.4s to 20.7s while the browser
 * calibration still read x1. A busy box is not a regression, so the test jobs
 * also sample ``/proc/loadavg`` while their suite runs (see the ``--load-log``
 * option) and the gate scales by the busier of the two measurements.
 *
 * When ``--metrics-out`` is given, a per-job metrics JSON array is written
 * next to the gate verdict. ``scripts/trend-publish.cjs`` merges those
 * snapshots into a ``ci-metrics`` branch history and renders an HTML trend
 * report, so per-job test durations are tracked across pipelines and
 * regressions show over time.
 *
 * Usage:
 *   node scripts/check-slow-tests.cjs [--threshold 5] [--job NAME[=SECONDS] ...] \
 *       [--load-log PATH ...] [--metrics-out file.json] report.xml [...]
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
// Instead each suite carries its own measurement of the machine it just ran on.
// ``tests/unit/ci-calibration.test.mjs`` does a fixed amount of CPU work in node
// and ``tests/e2e/ci-calibration.spec.cjs`` the same in the browser, so each
// test's duration arrives in a report that also holds that job's measurement of
// its own box, and each report is scaled by its own. A single run-wide factor
// measured by the unit job was not enough: the e2e job runs minutes later, and
// ``offline-merge.spec.cjs``'s cold open measured 5.7s on an idle box and 22.7s
// while other pipelines shared the runner -- the unit job had run while the box
// was quiet, so the e2e ceiling was scaled by 1 and the test redded the
// pipeline for the runner's load rather than its own cost.
//
// A regression still crosses a nominal ceiling (a test that got twice as slow
// does not change the calibration constant); a busy machine no longer does.
const CALIBRATION_TEST_FILE = 'tests/unit/ci-calibration.test.mjs';
const CALIBRATION_TEST_NAME =
    'measures this machine so the slow-test gate can tell a slow box from a slow test';

// The file-qualified id, as a report that carries ``file`` attributes spells it.
// Reports that do not are matched on ``CALIBRATION_TEST_NAME`` instead, so the
// gate finds its calibration on the CI image and on a laptop alike.
const CALIBRATION_TEST = `${CALIBRATION_TEST_FILE}::${CALIBRATION_TEST_NAME}`;

// The e2e suite's own calibration: the same fixed work, run in the browser the
// e2e tests drive, so the e2e report carries a measurement of the box *that job*
// ran on. Its name is deliberately different from the unit one -- the two
// workloads are in different engines and the gate has to tell them apart to pick
// the right reference -- and its reference is measured below.
const E2E_CALIBRATION_TEST_FILE = 'tests/e2e/ci-calibration.spec.cjs';
const E2E_CALIBRATION_TEST_NAME =
    'measures this browser machine so the slow-test gate can tell a slow box from a slow test';
const E2E_CALIBRATION_TEST = `${E2E_CALIBRATION_TEST_FILE}::${E2E_CALIBRATION_TEST_NAME}`;

// The browser calibration's own duration on an idle box, at the pinned 10,000,000
// units: 0.517s, 0.728s and 0.786s over three runs (the reported time also
// carries the page fixture, which is why it is larger than the loop itself).
// 0.8s sits just above the slowest idle run, so an idle box keeps its factor at
// 1. Re-measure this whenever the e2e CALIBRATION_ITERATIONS changes.
const E2E_CALIBRATION_REFERENCE_SECONDS = 0.8;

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

/**
 * The calibrations the gate can read, each with the reference its own workload
 * was measured against. A report is scaled by the calibration it contains; the
 * work is different in each engine (node's loop runs ~4.5x the iterations a
 * browser's does in the same time), so one shared reference would mis-scale one
 * of them by that ratio.
 * @type {{id: string, name: string, reference: number, label: string}[]}
 */
const CALIBRATIONS = [
    {
        id: CALIBRATION_TEST,
        name: CALIBRATION_TEST_NAME,
        reference: CALIBRATION_REFERENCE_SECONDS,
        label: 'unit',
    },
    {
        id: E2E_CALIBRATION_TEST,
        name: E2E_CALIBRATION_TEST_NAME,
        reference: E2E_CALIBRATION_REFERENCE_SECONDS,
        label: 'e2e',
    },
];

// Matches a whole testcase element -- self-closing or paired -- so the
// ``<skipped>`` child is visible to :func:`scanTests`. Attribute values may
// contain a raw '>' (Node's junit reporter escapes '<' as &lt; but leaves '>'
// alone, so a test named "...not <body>" arrives as ``&lt;body>``): a plain
// ``[^>]*`` therefore stops inside the name, treats the element as paired,
// and swallows every following testcase up to the next ``</testcase>`` --
// calibration included, which is how pipeline #2960's gate reported it
// missing from a report that contained it. Quoted strings are consumed
// whole so a '>' inside an attribute cannot end the tag. Both Node's junit
// reporter and Playwright's emit
// <testcase name=... classname=... file=... time=...>.
const TAG_ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const TESTCASE = new RegExp(
    `<testcase\\b${TAG_ATTRS}\\/>|<testcase\\b${TAG_ATTRS}>[\\s\\S]*?<\\/testcase>`,
    'g',
);
const TESTCASE_OPEN = new RegExp(`<testcase\\b${TAG_ATTRS}>`);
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
    TESTCASE.lastIndex = 0;
    while ((match = TESTCASE.exec(xml)) !== null) {
        const element = match[0];
        const tag = TESTCASE_OPEN.exec(element)[0];
        const timeAttr = ATTR('time').exec(tag);
        let duration = timeAttr ? Number.parseFloat(timeAttr[1]) : NaN;
        const skipped = /<skipped\b/.test(element);
        // A skipped testcase did not run, so it has no duration to be slow
        // with. Anything else without a readable time is unmeasured, and must
        // stay NaN: reading it as 0 made a reshaped or truncated report look
        // like a suite of instantaneous tests. ``main`` refuses such a report.
        if (!Number.isFinite(duration) || duration < 0) {
            duration = skipped ? 0 : NaN;
        }
        const name = (ATTR('name').exec(tag) || [])[1] || '<unnamed>';
        const file = (ATTR('file').exec(tag) || [])[1] || '';
        const classname = (ATTR('classname').exec(tag) || [])[1] || '';
        // Where the report gives no file, node's reporter still writes
        // ``classname="test"`` -- a placeholder, not a class -- so prefixing
        // the name with it would only make every id in the CI report read
        // ``test::<name>`` and bury the only part that identifies the test.
        let testId;
        if (file) {
            testId = `${relativeTestId(file)}::${name}`;
        } else if (classname && classname !== 'test') {
            testId = `${classname}::${name}`;
        } else {
            testId = name;
        }
        tests.push({ duration, testId, name, skipped });
    }
    return tests;
}

/**
 * How much slower this box was than the reference, from the calibration test's
 * own duration in the same report. Matched on the test's name as well as its
 * file-qualified id, because a report from the CI image carries no file to
 * qualify it with.
 * @param {{duration: number, testId: string, name?: string}[]} tests - Every
 *     testcase scanned.
 * @param {string} [calibrationId]
 * @param {number} [reference]
 * @param {number} [maxFactor]
 * @param {string} [calibrationName]
 * @returns {number|null} The factor, or null when the calibration test is absent.
 */
function loadFactor(
    tests,
    calibrationId = CALIBRATION_TEST,
    reference = CALIBRATION_REFERENCE_SECONDS,
    maxFactor = MAX_LOAD_FACTOR,
    calibrationName = CALIBRATION_TEST_NAME,
) {
    const measured = tests.filter(
        (test) => test.testId === calibrationId || test.name === calibrationName,
    );
    if (measured.length === 0) return null;
    // The slowest of them: a suite that reports the calibration twice (it does
    // not today) would otherwise be scaled by the luckier run.
    const seconds = Math.max(...measured.map((test) => test.duration));
    const factor = seconds / reference;
    return Number(Math.min(Math.max(factor, 1), maxFactor).toFixed(2));
}

/**
 * The factor a single report is judged by: the one its own calibration test
 * measured, or null when the report carries none (an e2e report from before the
 * browser calibration existed, or a job the gate knows nothing about).
 * @param {{duration: number, testId: string, name?: string}[]} tests
 * @returns {{factor: number, calibration: object}|null}
 */
function reportCalibration(tests) {
    for (const calibration of CALIBRATIONS) {
        const factor = loadFactor(
            tests,
            calibration.id,
            calibration.reference,
            MAX_LOAD_FACTOR,
            calibration.name,
        );
        if (factor !== null) return { factor, calibration };
    }
    return null;
}

/**
 * The factor a busy box justifies, from the load samples a test job took.
 *
 * Each line is ``<1-minute load average> <cores this job may use>``, written by
 * the job's sampler every couple of seconds while the suite ran. The busiest
 * sample wins: load 8 on 4 cores is a factor of 2, which is what the two
 * pipelines sharing this runner produced when #2071 redded unit tests that cost
 * half their measured time.
 *
 * The load average counts every runnable task, not just this job's, which is the
 * part of a wall clock that no in-suite calibration can see. It is clamped to
 * ``[1, maxFactor]`` like the calibration factors, so a permanently loaded box
 * cannot be used to hide a regression: at the cap a test still has to be four
 * times its nominal ceiling.
 *
 * @param {string[]} lines - The sampler's output, one sample per line.
 * @param {number} [maxFactor]
 * @returns {number|null} The factor, or null when no line parses (no sampler).
 */
function loadRoomFactor(lines, maxFactor = MAX_LOAD_FACTOR) {
    let worst = null;
    for (const line of lines) {
        const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s+([0-9]+)\s*$/.exec(line);
        if (!match) continue;
        const load = Number.parseFloat(match[1]);
        const cores = Number.parseInt(match[2], 10);
        if (!Number.isFinite(load) || !Number.isFinite(cores) || cores < 1) continue;
        const ratio = load / cores;
        if (worst === null || ratio > worst) worst = ratio;
    }
    if (worst === null) return null;
    return Number(Math.min(Math.max(worst, 1), maxFactor).toFixed(2));
}

/**
 * Read a job's load samples from disk.
 * @param {string} filePath - The ``--load-log`` path.
 * @returns {number|null} The factor, or null when the file is unreadable/empty.
 */
function loadFactorFromLog(filePath) {
    let raw;
    try {
        raw = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
        // A job that predates the sampler, or a locally built report set: the
        // calibration factor still applies, so this is not a reason to refuse.
        console.error(`check-slow-tests: no load samples in ${filePath}: ${error.message}`);
        return null;
    }
    return loadRoomFactor(raw.split('\n'));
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
        // The ceiling this job was actually judged by, so a run reads back as
        // the rule it was held to: the e2e job's 20s is not the unit job's 5s,
        // and neither is the scaled ceiling the log printed.
        ceiling_seconds: ceiling,
        // Recorded so a pipeline whose ceiling was scaled can be read back later:
        // the trend merges metric objects whole, so an extra key is harmless.
        // The run's factor, not this report's: the e2e report carries no
        // calibration test, and the ceiling it was held to is still the scaled
        // one.
        load_factor: factor ?? 1,
    };
}

/**
 * A ``--job`` argument: a job name, or ``NAME=SECONDS`` to hold that job to a
 * ceiling of its own instead of the run's ``--threshold``. A malformed one is a
 * usage error rather than a silently ignored flag: a mistyped ceiling would
 * otherwise leave the job judged by a threshold nobody meant to apply.
 * @param {string} spec - The argument after ``--job``.
 * @returns {{name: string, threshold: number|null}} The job and its own
 *     nominal ceiling, or null when it is held to ``--threshold``.
 */
function parseJob(spec) {
    if (typeof spec !== 'string' || spec === '') {
        throw new Error('--job needs a job name');
    }
    const separator = spec.indexOf('=');
    if (separator === -1) return { name: spec, threshold: null };
    const name = spec.slice(0, separator);
    const seconds = Number.parseFloat(spec.slice(separator + 1));
    if (!name || !Number.isFinite(seconds) || seconds < 0) {
        throw new Error(`--job ${spec}: expected NAME or NAME=SECONDS`);
    }
    return { name, threshold: seconds };
}

function jobLabel(index, jobs, filePath) {
    if (index < jobs.length && jobs[index]) return jobs[index].name;
    if (process.env.CI_JOB_NAME) return process.env.CI_JOB_NAME;
    const base = filePath.split(/[\\/]/).pop() || filePath;
    return base.replace(/\.xml$/i, '');
}

/**
 * The nominal ceiling a report is held to before the machine factor is applied.
 * @param {number} index - The report's position, which pairs it with its --job.
 * @param {{name: string, threshold: number|null}[]} jobs
 * @param {number} threshold - The run's --threshold, for a job without its own.
 * @returns {number} Seconds.
 */
function jobThreshold(index, jobs, threshold) {
    const entry = jobs[index];
    return entry && entry.threshold !== null ? entry.threshold : threshold;
}

function parseArgs(argv) {
    const files = [];
    const jobs = [];
    const loadLogs = [];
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
            jobs.push(parseJob(argv[i + 1]));
            i += 1;
        } else if (argv[i] === '--load-log') {
            if (!argv[i + 1]) throw new Error('--load-log needs a path');
            loadLogs.push(argv[i + 1]);
            i += 1;
        } else if (argv[i] === '--metrics-out') {
            if (!argv[i + 1]) throw new Error('--metrics-out needs a path');
            metricsOut = argv[i + 1];
            i += 1;
        } else {
            files.push(argv[i]);
        }
    }
    if (files.length === 0) {
        throw new Error('at least one JUnit XML report path is required');
    }
    if (loadLogs.length > files.length) {
        throw new Error(`${loadLogs.length} --load-log path(s) for ${files.length} report(s)`);
    }
    // --job is paired positionally too, so a surplus one names no report at
    // all: a ceiling written for a report that is not in this invocation is a
    // configuration error, not something to drop silently.
    if (jobs.length > files.length) {
        throw new Error(`${jobs.length} --job argument(s) for ${files.length} report(s)`);
    }
    return { files, jobs, loadLogs, threshold, metricsOut };
}

function main() {
    let files;
    let jobs;
    let loadLogs;
    let threshold;
    let metricsOut;
    try {
        ({ files, jobs, loadLogs, threshold, metricsOut } = parseArgs(process.argv.slice(2)));
    } catch (error) {
        console.error(`check-slow-tests: ${error.message}`);
        console.error(
            'Usage: node scripts/check-slow-tests.cjs [--threshold 5] ' +
                '[--job NAME[=SECONDS] ...] [--load-log PATH ...] ' +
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
    // A report the gate cannot measure is refused, not read as fast. An empty
    // report judges nothing, and "no test exceeded its ceiling" over it would be
    // a green light for a suite that never ran; a testcase whose ``time`` cannot
    // be read is unmeasured rather than instantaneous.
    for (const report of reports) {
        if (report.tests.length === 0) {
            console.error(
                `check-slow-tests: the ${report.job} report contains no testcases; `
                + 'a report that judged nothing cannot pass a duration gate',
            );
            process.exit(2);
        }
        const unreadable = report.tests.filter((test) => !Number.isFinite(test.duration));
        if (unreadable.length > 0) {
            console.error(
                `check-slow-tests: ${unreadable[0].testId} has no usable time attribute `
                + `in the ${report.job} report (${unreadable.length} testcase(s)); it did not `
                + 'run rather than run instantly, and a report without durations cannot be judged',
            );
            process.exit(2);
        }
        // An empty report is not the only way to measure nothing: a suite where
        // every testcase skipped (a platform guard, a missing fixture) has a
        // shape but no work, and "no test exceeded its ceiling" over it would
        // be a green light for a suite that never ran.
        if (report.tests.every((test) => test.skipped)) {
            console.error(
                `check-slow-tests: the ${report.job} report contains only skipped `
                + 'testcases; nothing ran, so it cannot vouch for the suite\'s duration',
            );
            process.exit(2);
        }
    }

    // Each report is measured by its own calibration. A report that carries none
    // still has to be judged, so it borrows the run's factor: the largest one any
    // report measured, which is the conservative reading of a job whose box was
    // not sampled on its own behalf.
    const measured = reports.map((report) => reportCalibration(report.tests));
    const runFactor = measured.reduce(
        (worst, found) => (found === null ? worst : Math.max(worst ?? 0, found.factor)),
        null,
    );
    const factor = runFactor;
    // The unit suite is being judged but carried no calibration: the gate would
    // have to guess the machine, so it refuses to judge instead of applying a
    // ceiling it cannot vouch for. The report is recognised by the job it is
    // paired with -- on CI the pipeline names it (``--job test:unit``), and off
    // CI the report's own name stands in -- as well as by an id under
    // ``tests/unit/``, which only a report carrying ``file`` attributes can
    // offer.
    const unitReport = reports.find(
        (report) => /(^|[^a-z])unit([^a-z]|$)/i.test(report.job)
            || report.tests.some((test) => test.testId.startsWith('tests/unit/')),
    );
    if (factor === null && unitReport) {
        console.error(
            `FAIL: the calibration test is missing from the unit report (${CALIBRATION_TEST}). `
                + 'Restore tests/unit/ci-calibration.test.mjs, or run the gate over the whole '
                + 'unit suite (tests/unit/*.test.mjs), because the ceiling is scaled by the '
                + 'machine it measures.',
        );
        process.exit(2);
    }
    // Each report is held to its own ceiling: the job's own nominal one when
    // its --job named one, otherwise --threshold, scaled by the factor that job
    // measured for itself (or the run's, when it carries no calibration).
    for (const [index, report] of reports.entries()) {
        const nominal = jobThreshold(index, jobs, threshold);
        const own = measured[index];
        // The box's load covers what the in-suite calibration cannot see: the
        // neighbours in the other repository's pipeline. The busier of the two
        // measurements decides, capped like any other factor.
        const sampled = loadLogs[index] === undefined
            ? null
            : loadFactorFromLog(loadLogs[index]);
        const calibrated = own === null ? (factor ?? 1) : own.factor;
        report.loadFactor = sampled;
        report.factor = Number(Math.min(Math.max(calibrated, sampled ?? 1), MAX_LOAD_FACTOR).toFixed(2));
        report.factorIsOwn = own !== null;
        report.ceiling = Number((nominal * report.factor).toFixed(2));
    }

    // Whether the reports are judged alike. When they are, a verdict can name
    // the ceiling alone; when they are not, every ceiling has to say which job
    // it binds, because the reader cannot tell from the number.
    const mixed = new Set(reports.map((report) => report.ceiling)).size > 1;

    const slow = reports
        .flatMap((report) => report.tests
            .filter((test) => test.duration > report.ceiling)
            .map((test) => ({ ...test, report })))
        .sort((a, b) => b.duration - a.duration);

    // Each report's factor travels with its own ceiling: the jobs measure
    // different boxes, so a single trailing factor would describe neither.
    const factorLabel = (report) => {
        if (report.factor === 1) return '';
        const source = report.loadFactor !== null && report.loadFactor >= report.factor
            ? ', from the run\'s load samples'
            : '';
        return ` x${report.factor} machine factor${source}`;
    };
    const describe = (report) => `${report.ceiling}s${factorLabel(report)}${mixed ? ` for ${report.job}` : ''}`;
    // The per-job pairings a mixed verdict lists, so "over its ceiling" is
    // readable back: test:unit 5s, test:e2e 20s x2.5 machine factor.
    const ceilingList = reports
        .map((report) => `${report.job} ${report.ceiling}s${factorLabel(report)}`)
        .join(', ');

    for (const test of slow) {
        console.log(`SLOW TEST (${test.duration.toFixed(2)}s > ${describe(test.report)}): ${test.testId}`);
    }

    // Metrics are written even when the gate trips: a red run's durations are
    // still worth recording (the artifact is uploaded with ``when: always``).
    if (metricsOut) {
        const metrics = reports.map(
            (report) => reportMetricsFromTests(report.tests, report.job, report.ceiling, report.factor),
        );
        fs.writeFileSync(metricsOut, `${JSON.stringify(metrics, null, 2)}\n`);
        console.log(`Wrote metrics for ${metrics.length} job(s) to ${metricsOut}`);
    }

    if (slow.length) {
        const worst = slow[0].duration.toFixed(2);
        console.error(mixed
            ? `FAIL: ${slow.length} test(s) over their job's ceiling — worst: ${worst}s (${ceilingList})`
            : `FAIL: ${slow.length} test(s) over the ${reports[0].ceiling}s ceiling${factorLabel(reports[0])} — worst: ${worst}s`);
        process.exit(1);
    }

    console.log(mixed
        ? `OK: no test exceeded its ceiling — ${ceilingList}`
        : `OK: no test exceeded the ${reports[0].ceiling}s ceiling${factorLabel(reports[0])}`);
}

module.exports = {
    CALIBRATIONS,
    CALIBRATION_TEST,
    CALIBRATION_TEST_FILE,
    CALIBRATION_TEST_NAME,
    CALIBRATION_REFERENCE_SECONDS,
    E2E_CALIBRATION_TEST,
    E2E_CALIBRATION_TEST_FILE,
    E2E_CALIBRATION_TEST_NAME,
    E2E_CALIBRATION_REFERENCE_SECONDS,
    MAX_LOAD_FACTOR,
    scanTests,
    relativeTestId,
    loadFactor,
    reportCalibration,
    loadRoomFactor,
    loadFactorFromLog,
    parseJob,
    parseArgs,
    slowTests,
    slowTestsFromXml,
    findSlowTests,
    reportMetricsFromTests,
};

if (require.main === module) {
    main();
}
