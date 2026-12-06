/**
 * The slow-test gate's own rules.
 *
 * ``scripts/check-slow-tests.cjs`` decides the pipeline's verdict from the JUnit
 * reports, so what it counts is load-bearing: a test that crosses the ceiling
 * has to fail the job, and one that does not has to leave it green. These tests
 * pin the arithmetic against reports in memory, the id normalisation that makes
 * a test's identity the same on a runner and on a developer's machine, and the
 * command-line verdict (exit status and message) on reports on disk.
 *
 * Each job may carry a ceiling of its own (``--job NAME=SECONDS``), because an
 * e2e test pays for a browser and a page that a unit test does not; where the
 * jobs are judged differently the verdict names the job each ceiling binds.
 * Every ceiling is still scaled by a machine factor, and each job is scaled by
 * the one *it* measured: the unit report holds an in-process calibration, the
 * e2e report a browser one, and a report that carries neither borrows the
 * run's. An exemption for one *test* still cannot be introduced without
 * changing this file.
 *
 * Both report shapes are pinned. A developer's Node writes ``file=`` on every
 * testcase and the gate can name a test by its path; the CI image's Node writes
 * no file at all, and there the gate has to find its calibration by test name.
 * Modelling only the local shape is how the scaling came to be off for every
 * pipeline run without a single test here going red.
 *
 * Run with: node --test tests/unit/check-slow-tests.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
    CALIBRATION_TEST,
    CALIBRATION_TEST_NAME,
    CALIBRATION_REFERENCE_SECONDS,
    E2E_CALIBRATION_TEST,
    E2E_CALIBRATION_TEST_NAME,
    E2E_CALIBRATION_REFERENCE_SECONDS,
    MAX_LOAD_FACTOR,
    scanTests,
    relativeTestId,
    loadFactor,
    loadRoomFactor,
    loadFactorFromLog,
    reportCalibration,
    slowTestsFromXml,
    reportMetricsFromTests,
    findSlowTests,
    parseArgs,
} = require('../../scripts/check-slow-tests.cjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'check-slow-tests.cjs');

/** A one-test JUnit report, shaped the way node --test writes them. */
function report({ file, name, time }) {
    return '<testsuites><testsuite name="test" tests="1">'
        + `<testcase name="${name}" time="${time}" classname="test" file="${file}"/>`
        + '</testsuite></testsuites>';
}

/** Run the gate the way the pipeline does, over reports written to disk. */
function runGate(args) {
    return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
}

/**
 * A report as the unit job produces it: the calibration test plus real cases.
 * @param {{duration: number}} calibration - The calibration test's duration.
 * @param {{file: string, name: string, time: number}[]} tests
 */
function unitReport(calibration, tests = []) {
    const cases = [
        `<testcase name="${CALIBRATION_TEST.split('::')[1]}" time="${calibration.duration}" `
            + `classname="calibration" file="${CALIBRATION_TEST.split('::')[0]}"/>`,
        ...tests.map(
            ({ file, name, time }) => `<testcase name="${name}" time="${time}" classname="test" file="${file}"/>`,
        ),
    ].join('');
    return `<testsuites><testsuite name="test" tests="${cases.length}">${cases}</testsuite></testsuites>`;
}

/**
 * A report in the shape test:unit's junit artifact has on CI: flat, with no
 * ``<testsuite>`` wrapper and no ``file`` attribute, exactly as node:22-slim --
 * the image ``NODE_IMAGE`` pins -- writes it (sampled from the unit-junit.xml of
 * pipeline #2018). Newer Node adds ``file``; the gate must work with both.
 * @param {{name: string, time: string|number}[]} cases
 */
function ciReport(cases) {
    return '<testsuites>'
        + cases.map(
            ({ name, time }) => `<testcase name="${name}" time="${time}" classname="test"/>`,
        ).join('')
        + '</testsuites>';
}

/** The calibration testcase as CI reports it: named, timed, and file-less. */
function ciCalibration(duration) {
    return { name: CALIBRATION_TEST_NAME, time: duration };
}

/** The e2e report as Playwright writes it: the browser calibration plus cases. */
function e2eReport(calibration, tests = []) {
    const cases = [
        `<testcase name="${E2E_CALIBRATION_TEST_NAME}" time="${calibration.duration}" `
            + `classname="ci-calibration.spec.cjs" file="/builds/x/${E2E_CALIBRATION_TEST.split('::')[0]}"/>`,
        ...tests.map(
            ({ file, name, time }) => `<testcase name="${name}" time="${time}" classname="${file.split('/').pop()}" file="${file}"/>`,
        ),
    ].join('');
    return `<testsuites><testsuite name="${E2E_CALIBRATION_TEST.split('::')[0]}" tests="${cases.length}">${cases}</testsuite></testsuites>`;
}

test('a test over the threshold is flagged, with its measured duration', () => {
    const xml = report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'slow one', time: '6.25' });
    const slow = slowTestsFromXml(xml, 5);
    assert.equal(slow.length, 1, 'a test past the ceiling trips the gate');
    assert.equal(slow[0].duration, 6.25);
    assert.equal(slow[0].testId, 'tests/unit/example.test.mjs::slow one');
});

test('a test at or under the threshold is not flagged', () => {
    const xml = report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: '5' });
    assert.deepEqual(slowTestsFromXml(xml, 5), [], 'exactly at the ceiling is not over it');
});

test('ids drop the runner checkout prefix so they are the same everywhere', () => {
    assert.equal(
        relativeTestId('/builds/plexichat/plexichat-client/tests/unit/x.test.mjs'),
        'tests/unit/x.test.mjs',
    );
    // The app's own sources are named the same way.
    assert.equal(relativeTestId('C:\\builds\\x\\src\\js\\app.js'), 'src/js/app.js');
    // A path with no repository-relative root is left alone rather than mangled.
    assert.equal(relativeTestId('/somewhere/else/x.test.mjs'), '/somewhere/else/x.test.mjs');
    const [scanned] = scanTests(report({ file: '/builds/x/tests/unit/x.test.mjs', name: 'n', time: '1' }));
    assert.equal(scanned.testId, 'tests/unit/x.test.mjs::n');
});

test('a skipped testcase with no time attribute counts as instantaneous', () => {
    // A test that did not run has no work to measure, so it cannot be slow. It
    // is the one case allowed to stand at zero without a duration.
    const xml = '<testsuites><testsuite><testcase name="skipped" classname="c">'
        + '<skipped message="not on this platform"/></testcase></testsuite></testsuites>';
    const [scanned] = scanTests(xml);
    assert.equal(scanned.duration, 0);
    assert.equal(scanned.testId, 'c::skipped');
});

test('a testcase that ran with no usable time is unmeasured, not instantaneous', () => {
    // Reading this as 0 turned a reshaped or truncated report into a suite of
    // instantaneous tests -- a green gate that measured nothing.
    const xml = '<testsuites><testsuite><testcase name="ran" classname="c"/></testsuite></testsuites>';
    const [scanned] = scanTests(xml);
    assert.ok(Number.isNaN(scanned.duration), 'a missing duration must not read as 0');
});

test('a file-less testcase is identified by its name, not by the reporter\'s placeholder', () => {
    // On the CI image every testcase reads ``classname="test"``, which names
    // nothing; prefixing the id with it made every entry in the report read
    // ``test::<name>`` and left the calibration unmatchable.
    const [scanned] = scanTests(ciReport([{ name: 'range paste', time: '1.5' }]));
    assert.equal(scanned.testId, 'range paste');
    assert.equal(scanned.name, 'range paste');
    assert.equal(scanned.duration, 1.5);
});

test('a > inside a testcase name does not swallow the testcases after it', () => {
    // Node's junit reporter escapes '<' but not '>', so a test named
    // "...not <body>" arrives as ``&lt;body>``. A naive ``[^>]*`` tag match
    // stops at that '>', treats the element as paired, and consumes
    // everything up to the next ``</testcase>`` -- calibration included.
    // Pipeline #2960's gate reported the calibration missing from a report
    // that contained it, for exactly this reason.
    const xml = ciReport([
        { name: 'removing the focused bookmark moves focus to the remaining row, not &lt;body>', time: '0.065670' },
        ciCalibration(CALIBRATION_REFERENCE_SECONDS * 2),
        { name: 'after the angle bracket', time: '0.5' },
    ]);
    const tests = scanTests(xml);
    assert.equal(tests.length, 3, 'every testcase is scanned, not swallowed by the one with a > in its name');
    assert.equal(tests[0].duration, 0.065670);
    assert.equal(loadFactor(tests), 2, 'the calibration after it is still found');
});

test('the calibration is found in a report that carries no file attribute', () => {
    const xml = ciReport([
        ciCalibration(CALIBRATION_REFERENCE_SECONDS * 3),
        { name: 'range paste', time: '0.5' },
    ]);
    assert.equal(
        loadFactor(scanTests(xml)),
        3,
        'the CI image writes no file, and the gate still has to measure the machine',
    );
    // The file-qualified id still matches, so a local report scales too.
    assert.equal(loadFactor([{ testId: CALIBRATION_TEST, duration: CALIBRATION_REFERENCE_SECONDS * 2 }]), 2);
});

test('the gate scales a file-less unit report, as the pipeline hands it one', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    // The calibration of the real failed run: 0.5919s against the 0.4s
    // reference. Before this was matchable, the gate rounded that to a factor
    // of 1 and held the heaviest DOM test to the raw 5s.
    writeFileSync(reportPath, ciReport([
        ciCalibration(0.5919),
        { name: 'copy of a multi-cell range pastes types and formulas at the target', time: '6.9' },
    ]));

    const run = runGate(['--job', 'test:unit=5', reportPath]);
    assert.equal(run.status, 0, `expected the loaded box to pass:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /OK: no test exceeded the 7\.4s ceiling x1\.48 machine factor/);
});

test('a file-less unit report with no calibration is refused, not judged flat', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    writeFileSync(reportPath, ciReport([{ name: 'quick one', time: '1.5' }]));

    const run = runGate(['--job', 'test:unit=5', reportPath]);
    assert.equal(run.status, 2, `expected the gate to refuse:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /calibration test is missing from the unit report/);
});

test('metrics report the worst test and the count over the ceiling', () => {
    const xml = '<testsuites><testsuite>'
        + '<testcase name="a" file="/builds/x/tests/unit/x.test.mjs" time="0.5"/>'
        + '<testcase name="b" file="/builds/x/tests/unit/x.test.mjs" time="7.5"/>'
        + '</testsuite></testsuites>';
    const metrics = reportMetricsFromTests(scanTests(xml), 'test:unit', 5);
    assert.equal(metrics.job, 'test:unit');
    assert.equal(metrics.test_count, 2);
    assert.equal(metrics.total_seconds, 8);
    assert.equal(metrics.worst_test_seconds, 7.5);
    assert.equal(metrics.worst_test, 'tests/unit/x.test.mjs::b');
    assert.equal(metrics.slow_count, 1);
});

test('the gate exits 0 on a clean report and writes the metrics beside it', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    const metricsPath = join(dir, 'test-durations.json');
    writeFileSync(
        reportPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: 1.5 }],
        ),
    );

    const run = runGate(['--threshold', '5', '--job', 'test:unit', '--metrics-out', metricsPath, reportPath]);
    assert.equal(run.status, 0, `expected a green gate:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /OK: no test exceeded the 5s ceiling/);
    const metrics = JSON.parse(readFileSync(metricsPath, 'utf8'));
    assert.equal(metrics.length, 1);
    assert.equal(metrics[0].job, 'test:unit');
    assert.equal(metrics[0].slow_count, 0);
    assert.equal(metrics[0].load_factor, 1, 'an idle run is not scaled');
});

test('the gate exits 1 and names the offender on a report with a slow test', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    writeFileSync(
        reportPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'slow one', time: 12 }],
        ),
    );

    const run = runGate([reportPath]);
    assert.equal(run.status, 1, `expected the gate to fail:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /SLOW TEST \(12\.00s > 5s\): tests\/unit\/example\.test\.mjs::slow one/);
    assert.match(run.stderr, /FAIL: 1 test\(s\) over the 5s ceiling — worst: 12\.00s/);
});

test('the test the gate matches for calibration exists under exactly that name', () => {
    for (const [id, name, reference, where] of [
        [CALIBRATION_TEST, CALIBRATION_TEST_NAME, CALIBRATION_REFERENCE_SECONDS, 'unit'],
        [E2E_CALIBRATION_TEST, E2E_CALIBRATION_TEST_NAME, E2E_CALIBRATION_REFERENCE_SECONDS, 'e2e'],
    ]) {
        const [file, declaredName] = id.split('::');
        assert.equal(declaredName, name, `${where}: the id and the name have to agree`);
        const source = readFileSync(resolve(ROOT, file), 'utf8');
        const declared = new RegExp(`test\\(\\s*['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
        assert.match(
            source,
            declared,
            `${file} no longer declares \`${name}\`: the gate would judge that job's report `
                + 'without a measurement of its machine, so rename both together',
        );
        assert.ok(reference > 0, `${where}: the reference has to be a real measurement`);
    }
});

test('a busy box scales the ceiling by what the calibration test measured', () => {
    // The calibration test takes three times its reference time, so the box was
    // three times as slow for every test in the report.
    assert.equal(loadFactor([{ testId: CALIBRATION_TEST, duration: CALIBRATION_REFERENCE_SECONDS * 3 }]), 3);
});

test('an idle box is never scaled below the nominal ceiling', () => {
    assert.equal(loadFactor([{ testId: CALIBRATION_TEST, duration: CALIBRATION_REFERENCE_SECONDS / 2 }]), 1);
    assert.equal(loadFactor([{ testId: CALIBRATION_TEST, duration: 0 }]), 1);
});

test('the machine factor is capped so an overloaded runner cannot turn the gate off', () => {
    const absurd = loadFactor([{ testId: CALIBRATION_TEST, duration: CALIBRATION_REFERENCE_SECONDS * 100 }]);
    assert.equal(absurd, MAX_LOAD_FACTOR);
});

test('no calibration test in the report means no factor, not a guessed one', () => {
    assert.equal(loadFactor([{ testId: 'tests/unit/x.test.mjs::n', duration: 9 }]), null);
});

test('the gate scales a loaded report and still fails a real regression in it', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const loaded = join(dir, 'loaded.xml');
    const regressed = join(dir, 'regressed.xml');
    // 3x the reference: ceiling 15s. The heaviest unit test as measured on a
    // 3x-oversubscribed box (6.8s) is legitimate and must pass; a test that has
    // genuinely regressed past the scaled ceiling must not.
    writeFileSync(
        loaded,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS * 3 },
            [{ file: '/builds/x/tests/unit/local-viewer-range.test.mjs', name: 'range paste', time: 6.8 }],
        ),
    );
    const ok = runGate([loaded]);
    assert.equal(ok.status, 0, `expected the loaded box to pass:\n${ok.stdout}\n${ok.stderr}`);
    assert.match(ok.stdout, /OK: no test exceeded the 15s ceiling x3 machine factor/);

    writeFileSync(
        regressed,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS * 3 },
            [{ file: '/builds/x/tests/unit/local-viewer-range.test.mjs', name: 'range paste', time: 40 }],
        ),
    );
    const bad = runGate([regressed]);
    assert.equal(bad.status, 1, `expected the regression to fail:\n${bad.stdout}\n${bad.stderr}`);
    assert.match(bad.stderr, /FAIL: 1 test\(s\) over the 15s ceiling x3 machine factor/);
});

test('a unit report with no calibration test is refused rather than guessed at', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    writeFileSync(
        reportPath,
        report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: '1.5' }),
    );
    const run = runGate([reportPath]);
    assert.equal(run.status, 2, `expected the gate to refuse:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /calibration test is missing from the unit report/);
});

test('an e2e-only report has no calibration to scale by, and is judged flat', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'e2e.xml');
    writeFileSync(
        reportPath,
        report({ file: '/builds/x/tests/e2e/chat.spec.js', name: 'loads the chat', time: '1.5' }),
    );
    const run = runGate(['--job', 'test:e2e', reportPath]);
    assert.equal(run.status, 0, `expected a green gate:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /OK: no test exceeded the 5s ceiling$/m);
});

test('the gate fails closed (exit 2) on a report it cannot read', () => {
    const run = runGate([join(tmpdir(), 'no-such-report-9f2c1a.xml')]);
    assert.equal(run.status, 2, `expected the gate to refuse to judge:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /cannot read report/);
});

test('the gate refuses a report with no testcases instead of calling it green', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    writeFileSync(reportPath, '<testsuites><testsuite name="test" tests="0"></testsuite></testsuites>');

    const run = runGate(['--job', 'test:unit', reportPath]);
    assert.equal(run.status, 2, `expected an empty report to be refused:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /contains no testcases/);
    assert.doesNotMatch(run.stdout, /OK:/, '"no test exceeded its ceiling" must not be printed');
});

test('the gate refuses a testcase whose duration cannot be read', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    writeFileSync(
        reportPath,
        '<testsuites><testsuite name="test" tests="2">'
            + `<testcase name="${CALIBRATION_TEST_NAME}" time="${CALIBRATION_REFERENCE_SECONDS}" classname="calibration"/>`
            + '<testcase name="unmeasured" classname="test" file="/builds/x/tests/unit/x.test.mjs"/>'
            + '</testsuite></testsuites>',
    );

    const run = runGate(['--job', 'test:unit', reportPath]);
    assert.equal(run.status, 2, `expected an unmeasured testcase to be refused:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /no usable time attribute/);
    assert.match(run.stderr, /tests\/unit\/x\.test\.mjs::unmeasured/);
    assert.doesNotMatch(run.stdout, /OK:/);
});

test('a skipped testcase with no duration does not fail the gate', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    writeFileSync(
        reportPath,
        '<testsuites><testsuite name="test" tests="2">'
            + `<testcase name="${CALIBRATION_TEST_NAME}" time="${CALIBRATION_REFERENCE_SECONDS}" classname="calibration"/>`
            + '<testcase name="skipped" classname="test" file="/builds/x/tests/unit/x.test.mjs">'
            + '<skipped message="not on this platform"/></testcase>'
            + '</testsuite></testsuites>',
    );

    const run = runGate(['--job', 'test:unit', reportPath]);
    assert.equal(run.status, 0, `expected the skipped case to stay green:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /OK: no test exceeded the 5s ceiling/);
});

test('a --job may name the ceiling that job is held to', () => {
    const parsed = parseArgs(['--job', 'test:unit=5', '--job', 'test:e2e=30', 'a.xml', 'b.xml']);
    assert.deepEqual(parsed.jobs, [
        { name: 'test:unit', threshold: 5 },
        { name: 'test:e2e', threshold: 30 },
    ]);
    assert.equal(parsed.threshold, 5, 'the run-wide default is untouched');
});

test('a --job with no ceiling of its own falls back to the run threshold', () => {
    const parsed = parseArgs(['--threshold', '7', '--job', 'test:e2e', 'e2e.xml']);
    assert.deepEqual(parsed.jobs, [{ name: 'test:e2e', threshold: null }]);
});

test('a malformed --job is a usage error, not a quietly ignored flag', () => {
    for (const spec of ['test:e2e=', '=30', 'test:e2e=abc', 'test:e2e=-1', '']) {
        assert.throws(
            () => parseArgs(['--job', spec, 'a.xml']),
            /--job/,
            `--job ${spec} should be refused rather than silently applied`,
        );
    }
    assert.throws(() => parseArgs(['a.xml', '--job']), /--job needs a job name/);
});

test('each job is held to its own ceiling, and a verdict names the job it binds', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unitPath = join(dir, 'unit-junit.xml');
    const e2ePath = join(dir, 'e2e.xml');
    writeFileSync(
        unitPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'slow one', time: 6 }],
        ),
    );
    // The same 6s in the e2e report: an e2e test pays for a browser and a page,
    // so 6s there is inside its own 30s ceiling and must not be reported.
    writeFileSync(
        e2ePath,
        report({ file: '/builds/x/tests/e2e/chat.spec.cjs', name: 'loads the chat', time: '6' }),
    );

    const run = runGate([
        '--job', 'test:unit=5', '--job', 'test:e2e=30',
        unitPath, e2ePath,
    ]);
    assert.equal(run.status, 1, `expected the unit test to fail the gate:\n${run.stdout}\n${run.stderr}`);
    assert.match(
        run.stdout,
        /SLOW TEST \(6\.00s > 5s for test:unit\): tests\/unit\/example\.test\.mjs::slow one/,
    );
    assert.doesNotMatch(run.stdout, /chat\.spec/, 'the e2e report is judged by its own ceiling');
    assert.match(
        run.stderr,
        /FAIL: 1 test\(s\) over their job's ceiling — worst: 6\.00s \(test:unit 5s, test:e2e 30s\)/,
    );
});

test('the machine factor scales each job by its own nominal ceiling', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unitPath = join(dir, 'unit-junit.xml');
    const e2ePath = join(dir, 'e2e.xml');
    // Twice the reference: ceiling 10s for the unit job and 60s for e2e, so a
    // 9s unit test and a 45s e2e test are both legitimate on this box.
    writeFileSync(
        unitPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS * 2 },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'heavy one', time: 9 }],
        ),
    );
    writeFileSync(
        e2ePath,
        report({ file: '/builds/x/tests/e2e/chat.spec.cjs', name: 'loads the chat', time: '45' }),
    );

    const run = runGate(['--job', 'test:unit=5', '--job', 'test:e2e=30', unitPath, e2ePath]);
    assert.equal(run.status, 0, `expected both jobs to pass:\n${run.stdout}\n${run.stderr}`);
    assert.match(
        run.stdout,
        /OK: no test exceeded its ceiling — test:unit 10s x2 machine factor, test:e2e 60s x2 machine factor/,
    );
});

test('an e2e report is scaled by the browser calibration in its own report', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unitPath = join(dir, 'unit-junit.xml');
    const e2ePath = join(dir, 'test-results.xml');
    // The unit job ran on a quiet box (factor 1). The e2e job ran later, on a
    // box shared with other pipelines: its browser calibration took three times
    // its reference, and its cold-open test -- 5.7s on an idle box -- measured
    // 22.7s. Scaled by the unit factor this was a false red (#2045: 22.70s over
    // the 20s ceiling); scaled by the measurement from its own report it is not.
    writeFileSync(
        unitPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: 1.5 }],
        ),
    );
    writeFileSync(
        e2ePath,
        e2eReport(
            { duration: E2E_CALIBRATION_REFERENCE_SECONDS * 3 },
            [{
                file: '/builds/x/tests/e2e/offline-merge.spec.cjs',
                name: 'PlexiSum offline merge › cold-opens from cache, edits offline, and merges back after reconnect',
                time: 22.7,
            }],
        ),
    );

    const run = runGate(['--job', 'test:unit=5', '--job', 'test:e2e=20', unitPath, e2ePath]);
    assert.equal(run.status, 0, `expected the loaded e2e box to pass:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /OK: no test exceeded its ceiling — test:unit 5s, test:e2e 60s x3 machine factor/);
});

test('a regression in the e2e suite still crosses the scaled ceiling', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const e2ePath = join(dir, 'test-results.xml');
    // 3x box: the 20s ceiling becomes 60s. A test that has actually regressed
    // past that -- not merely measured on a loaded box -- must still fail.
    writeFileSync(
        e2ePath,
        e2eReport(
            { duration: E2E_CALIBRATION_REFERENCE_SECONDS * 3 },
            [{ file: '/builds/x/tests/e2e/chat.spec.cjs', name: 'loads the chat', time: 95 }],
        ),
    );

    const run = runGate(['--job', 'test:e2e=20', e2ePath]);
    assert.equal(run.status, 1, `expected the regression to fail:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /SLOW TEST \(95\.00s > 60s x3 machine factor\): tests\/e2e\/chat\.spec\.cjs::loads the chat/);
});

test('the e2e calibration is told apart from the unit one by name', () => {
    assert.notEqual(E2E_CALIBRATION_TEST_NAME, CALIBRATION_TEST_NAME);
    assert.equal(reportCalibration([{ testId: E2E_CALIBRATION_TEST, duration: E2E_CALIBRATION_REFERENCE_SECONDS * 2 }]).factor, 2);
    assert.equal(reportCalibration([{ testId: CALIBRATION_TEST, duration: CALIBRATION_REFERENCE_SECONDS * 2 }]).factor, 2);
    assert.equal(reportCalibration([{ testId: 'tests/e2e/chat.spec.cjs::loads the chat', duration: 9 }]), null);
});

test('a report with no calibration of its own borrows the run factor', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unitPath = join(dir, 'unit-junit.xml');
    const barePath = join(dir, 'bench.json.xml');
    writeFileSync(
        unitPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS * 2 },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: 1.5 }],
        ),
    );
    // test:bench carries no calibration test of its own.
    writeFileSync(
        barePath,
        report({ file: '/builds/x/tests/bench/bench.test.mjs', name: 'bench RATE', time: '8' }),
    );

    const run = runGate(['--job', 'test:unit=5', '--job', 'test:bench=5', unitPath, barePath]);
    assert.equal(run.status, 0, `expected the run factor to cover the bare report:\n${run.stdout}\n${run.stderr}`);
    // Both jobs were scaled by the same run factor, so they are held to one
    // ceiling and the verdict reads as a single one.
    assert.match(run.stdout, /OK: no test exceeded the 10s ceiling x2 machine factor$/m);
});

test('jobs held to the same ceiling read as one ceiling', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unitPath = join(dir, 'unit-junit.xml');
    const e2ePath = join(dir, 'e2e.xml');
    writeFileSync(
        unitPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: 1.5 }],
        ),
    );
    writeFileSync(
        e2ePath,
        report({ file: '/builds/x/tests/e2e/chat.spec.cjs', name: 'loads the chat', time: '1.5' }),
    );

    const run = runGate(['--job', 'test:unit=5', '--job', 'test:e2e=5', unitPath, e2ePath]);
    assert.equal(run.status, 0, `expected a green gate:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /OK: no test exceeded the 5s ceiling$/m);
});

test('metrics record each job against the ceiling it was judged by', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unitPath = join(dir, 'unit-junit.xml');
    const e2ePath = join(dir, 'e2e.xml');
    const metricsPath = join(dir, 'test-durations.json');
    writeFileSync(
        unitPath,
        unitReport(
            { duration: CALIBRATION_REFERENCE_SECONDS },
            [{ file: '/builds/x/tests/unit/example.test.mjs', name: 'quick one', time: 1.5 }],
        ),
    );
    writeFileSync(
        e2ePath,
        report({ file: '/builds/x/tests/e2e/chat.spec.cjs', name: 'loads the chat', time: '25' }),
    );

    const run = runGate([
        '--job', 'test:unit=5', '--job', 'test:e2e=30', '--metrics-out', metricsPath,
        unitPath, e2ePath,
    ]);
    assert.equal(run.status, 0, `expected a green gate:\n${run.stdout}\n${run.stderr}`);
    const metrics = JSON.parse(readFileSync(metricsPath, 'utf8'));
    assert.deepEqual(metrics.map((entry) => entry.job), ['test:unit', 'test:e2e']);
    // The 25s e2e test is counted against the 30s e2e ceiling, not the unit
    // job's 5s, and each entry says which ceiling it was judged by.
    assert.deepEqual(metrics.map((entry) => entry.slow_count), [0, 0]);
    assert.deepEqual(metrics.map((entry) => entry.ceiling_seconds), [5, 30]);
});

test('the load samples turn a busy box into a machine factor', () => {
    // #2071: two pipelines on 4 cores, the box at load 8, and the range-paste
    // test at 8.5s while it costs 1.9s idle. The unit calibration read 1.43.
    assert.equal(loadRoomFactor(['8.02 4']), 2);
    assert.equal(loadRoomFactor(['0.40 4', '1.20 4']), 1);
    assert.equal(loadRoomFactor(['40 4']), MAX_LOAD_FACTOR, 'the cap bounds how lax a box can make the gate');
    // The busiest sample decides, not the first or the average: a suite that
    // ran through one contended stretch is judged by that stretch.
    assert.equal(loadRoomFactor(['1.10 4', '8.02 4', '1.40 4']), 2);
});

test('load samples that do not parse are no measurement at all', () => {
    assert.equal(loadRoomFactor([]), null);
    assert.equal(loadRoomFactor(['', 'garbage', '8.0']), null, 'a line without a core count is not a sample');
    assert.equal(loadRoomFactor(['8.0 0']), null, 'zero cores would divide by zero');
});

test('a missing load log falls back to the calibration instead of refusing', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    assert.equal(loadFactorFromLog(join(dir, 'absent.log')), null);
});

test('a busy runner does not fail a test that its own calibration cannot see', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    const loadPath = join(dir, 'unit-load.log');
    // The calibration ran while the neighbour pipeline was between jobs, so it
    // reads x1; the sampler caught the load the heavy test actually ran under.
    writeFileSync(reportPath, ciReport([
        ciCalibration(CALIBRATION_REFERENCE_SECONDS),
        { name: 'copy of a multi-cell range pastes types and formulas at the target', time: '8.5' },
    ]));
    writeFileSync(loadPath, '0.90 4\n8.02 4\n1.40 4\n');

    const passed = runGate(['--job', 'test:unit=5', '--load-log', loadPath, reportPath]);
    assert.equal(passed.status, 0, `expected the busy box to pass:\n${passed.stdout}\n${passed.stderr}`);
    assert.match(passed.stdout, /OK: no test exceeded the 10s ceiling x2 machine factor/);

    // The same test without the load samples is a failure, which is what #2071
    // was: the pipeline redded for standing in a queue.
    const failed = runGate(['--job', 'test:unit=5', reportPath]);
    assert.equal(failed.status, 1, 'the calibration alone says x1, so 8.5s is over 5s');
});

test('a regression is still caught on a busy runner', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'unit-junit.xml');
    const loadPath = join(dir, 'unit-load.log');
    writeFileSync(reportPath, ciReport([
        ciCalibration(CALIBRATION_REFERENCE_SECONDS),
        // Four times its own cost: past the 5s nominal ceiling even at the cap.
        { name: 'a test that got four times slower', time: '21' },
    ]));
    writeFileSync(loadPath, '40.0 4\n');

    const run = runGate(['--job', 'test:unit=5', '--load-log', loadPath, reportPath]);
    assert.equal(run.status, 1, `a 21s test is over the capped ceiling:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /SLOW TEST \(21\.00s > 20s x4 machine factor/);
});

test('the gate refuses a report whose every testcase was skipped', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'e2e.xml');
    writeFileSync(
        reportPath,
        '<testsuites><testsuite name="test" tests="2">'
            + '<testcase name="needs a browser" classname="test" file="/builds/x/tests/e2e/a.spec.cjs">'
            + '<skipped message="no browser"/></testcase>'
            + '<testcase name="needs a server" classname="test" file="/builds/x/tests/e2e/b.spec.cjs">'
            + '<skipped message="no server"/></testcase>'
            + '</testsuite></testsuites>',
    );

    const run = runGate(['--job', 'test:e2e', reportPath]);
    assert.equal(run.status, 2, `an all-skipped report judges nothing:\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stderr, /contains only skipped testcases/);
    assert.doesNotMatch(run.stdout, /OK:/);
});

test('a --job that names no report is a usage error, not a dropped ceiling', () => {
    assert.throws(
        () => parseArgs(['--job', 'test:unit=5', '--job', 'test:e2e=30', 'unit.xml']),
        /2 --job argument\(s\) for 1 report\(s\)/,
    );
    // A short list is still allowed: the remaining reports fall back to the run
    // threshold, which is how a locally assembled report set is judged.
    assert.equal(parseArgs(['--job', 'test:unit=5', 'unit.xml', 'extra.xml']).jobs.length, 1);
});

test('--metrics-out without a path is a usage error, not a silently lost artifact', () => {
    assert.throws(() => parseArgs(['a.xml', '--metrics-out']), /--metrics-out needs a path/);
});

test('findSlowTests reads a report from disk', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'slow-tests-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const reportPath = join(dir, 'r.xml');
    writeFileSync(
        reportPath,
        report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'slow one', time: '9' }),
    );

    assert.deepEqual(findSlowTests(reportPath, 5).map((test) => test.testId), [
        'tests/unit/example.test.mjs::slow one',
    ]);
    assert.deepEqual(findSlowTests(reportPath, 10), []);
});
