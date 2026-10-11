/**
 * The slow-test gate's own rules.
 *
 * ``scripts/check-slow-tests.cjs`` decides the pipeline's verdict from the JUnit
 * reports, so its arithmetic and its registry are load-bearing: a budget that
 * does not apply, or one that applies to a test that no longer exists, silently
 * changes what the gate checks. These tests pin both, plus the id normalisation
 * that lets a registry entry written here match a report produced on a runner
 * that checks the repository out somewhere else.
 *
 * The core functions take raw XML text and a plain budgets object, so every
 * case below is a report in memory -- no fixtures, no filesystem.
 *
 * Run with: node --test tests/unit/check-slow-tests.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
    SLOW_TEST_BUDGETS,
    scanTests,
    relativeTestId,
    effectiveThreshold,
    staleBudgets,
    slowTestsFromXml,
} = require('../../scripts/check-slow-tests.cjs');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');

/** A one-test JUnit report, shaped the way node --test writes them. */
function report({ file, name, time }) {
    return '<testsuites><testsuite name="test" tests="1">'
        + `<testcase name="${name}" time="${time}" classname="test" file="${file}"/>`
        + '</testsuite></testsuites>';
}

const BUDGETED = 'tests/unit/example.test.mjs::a budgeted test';
const BUDGETS = { [BUDGETED]: { seconds: 10, reason: 'test fixture' } };

test('a test over the threshold but inside its budget is not flagged', () => {
    const xml = report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'a budgeted test', time: '8.5' });
    assert.deepEqual(slowTestsFromXml(xml, 5, BUDGETS), []);
});

test('a registered test is still judged by its budget, not by the threshold', () => {
    const xml = report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'a budgeted test', time: '10.5' });
    const slow = slowTestsFromXml(xml, 5, BUDGETS);
    assert.equal(slow.length, 1, 'a test past its own budget still trips the gate');
    assert.equal(slow[0].duration, 10.5);
});

test('an unregistered test over the threshold is flagged as before', () => {
    const xml = report({ file: '/builds/x/tests/unit/other.test.mjs', name: 'an unregistered test', time: '6' });
    const slow = slowTestsFromXml(xml, 5, BUDGETS);
    assert.equal(slow.length, 1);
    assert.equal(slow[0].testId, 'tests/unit/other.test.mjs::an unregistered test');
});

test('a test under the threshold is never flagged, budget or not', () => {
    const xml = report({ file: '/builds/x/tests/unit/example.test.mjs', name: 'a budgeted test', time: '4.9' });
    assert.deepEqual(slowTestsFromXml(xml, 5, BUDGETS), []);
});

test('ids drop the runner checkout prefix so a budget written here matches', () => {
    assert.equal(
        relativeTestId('/builds/plexichat/plexichat-client/tests/unit/x.test.mjs'),
        'tests/unit/x.test.mjs',
    );
    // A path with no repository-relative root is left alone rather than mangled.
    assert.equal(relativeTestId('/somewhere/else/x.test.mjs'), '/somewhere/else/x.test.mjs');
    const [scanned] = scanTests(report({ file: '/builds/x/tests/unit/x.test.mjs', name: 'n', time: '1' }));
    assert.equal(scanned.testId, 'tests/unit/x.test.mjs::n');
});

test('a budget that matched no test is reported as stale', () => {
    assert.deepEqual(staleBudgets(new Set([BUDGETED]), BUDGETS), []);
    assert.deepEqual(staleBudgets(new Set(), BUDGETS), [BUDGETED]);
});

test('the effective ceiling is the budget when there is one, else the threshold', () => {
    assert.equal(effectiveThreshold(BUDGETED, 5, BUDGETS), 10);
    assert.equal(effectiveThreshold('tests/unit/other.test.mjs::n', 5, BUDGETS), 5);
});

test('every registered budget names a real test, with a reason', () => {
    const ids = Object.keys(SLOW_TEST_BUDGETS);
    assert.ok(ids.length > 0, 'the registry is empty; the gate would be a bare threshold again');
    for (const id of ids) {
        const entry = SLOW_TEST_BUDGETS[id];
        const [file, name] = id.split('::');
        assert.ok(
            entry.seconds > 5,
            `${id}: a budget at or below the 5s threshold belongs in the threshold, not the registry`,
        );
        assert.ok(entry.reason && entry.reason.length > 20, `${id}: needs a reason, not a label`);
        assert.ok(existsSync(resolve(ROOT, file)), `${id}: ${file} does not exist`);
        // The test has to be declared in that file under exactly this name, or
        // the budget is dead and the stale check will fail the next pipeline.
        const source = readFileSync(resolve(ROOT, file), 'utf8');
        const declared = new RegExp(`test\\(\\s*['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
        assert.match(source, declared, `${id}: no test() with this name in ${file}`);
    }
});

test('the measured heavy tests are the ones registered', () => {
    // Pinned so a future edit to the registry is deliberate: these are the
    // tests that were measured over the 5s threshold when the runner is busy.
    const expected = [
        'tests/unit/local-viewer-range.test.mjs::copy of a multi-cell range pastes types and formulas at the target',
        'tests/unit/local-viewer-range.test.mjs::a single copied cell pasted over a range fills the whole selection',
        'tests/unit/local-viewer-clipboard.test.mjs::Ctrl+C copies and Ctrl+V pastes a cell into another cell',
        'tests/unit/module-import-safety.test.mjs::every client module imports in a browser-like environment',
    ];
    assert.deepEqual(Object.keys(SLOW_TEST_BUDGETS).sort(), expected.slice().sort());
});
