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
 * Every test is judged by the same ceiling, scaled by the machine factor the
 * unit suite measures for itself: those functions take a threshold and nothing
 * else, so an exemption for one test cannot be introduced without changing this
 * file, and the scaling constant is pinned below.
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
    CALIBRATION_REFERENCE_SECONDS,
    MAX_LOAD_FACTOR,
    scanTests,
    relativeTestId,
    loadFactor,
    slowTestsFromXml,
    reportMetricsFromTests,
    findSlowTests,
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

test('a testcase with no time attribute counts as instantaneous, not as a failure', () => {
    const xml = '<testsuites><testsuite><testcase name="skipped" classname="c"/></testsuite></testsuites>';
    const [scanned] = scanTests(xml);
    assert.equal(scanned.duration, 0);
    assert.equal(scanned.testId, 'c::skipped');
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
    const [file, name] = CALIBRATION_TEST.split('::');
    const source = readFileSync(resolve(ROOT, file), 'utf8');
    const declared = new RegExp(`test\\(\\s*['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
    assert.match(
        source,
        declared,
        `${file} no longer declares \`${name}\`: the gate would refuse every unit report `
            + 'for want of a measurement of the machine, so rename both together',
    );
    assert.ok(CALIBRATION_REFERENCE_SECONDS > 0, 'the reference has to be a real measurement');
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
