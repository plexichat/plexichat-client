// Accessibility regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the PlexiSum "Goal
// Seek" panel in src/js/suite/apps/plexisum/workspace/panels-data.js rendered
// three inputs (set cell, target value, by-changing cell) with only their
// placeholders as accessible names. No <label>, aria-label or aria-labelledby
// was associated, so assistive tech announced only a hint that vanishes once
// the user types. Each input now declares an explicit aria-label. Scalar /
// source assertions only -- no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here). These fail on the
// unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url),
    'utf8',
);

/** Body of openGoalSeekPanel(), bounded by openSolverPanel(). */
function goalSeekBody() {
    const start = SRC.indexOf('function openGoalSeekPanel()');
    assert.ok(start >= 0, 'expected Goal Seek panel in panels-data.js');
    const end = SRC.indexOf('function openSolverPanel(', start + 1);
    assert.ok(end > start, 'Goal Seek panel body must be bounded by openSolverPanel');
    return SRC.slice(start, end);
}

/** Construction block of one Goal Seek input up to the next control. */
function controlBlock(varName, nextToken) {
    const body = goalSeekBody();
    const start = body.indexOf(`const ${varName} = document.createElement('input');`);
    assert.ok(start >= 0, `expected ${varName} input in Goal Seek panel`);
    const end = body.indexOf(nextToken, start + 1);
    assert.ok(end > start, `${varName} block must be bounded`);
    return body.slice(start, end);
}

test('Goal Seek inputs keep their placeholder hints', () => {
    assert.match(controlBlock('setCell', 'const toValue'), /setCell\.placeholder\s*=\s*['"]Set cell \(formula\)['"]/);
    assert.match(controlBlock('toValue', 'const byCell'), /toValue\.placeholder\s*=\s*['"]To value['"]/);
    assert.match(controlBlock('byCell', 'const run'), /byCell\.placeholder\s*=\s*['"]By changing cell['"]/);
});

test('Goal Seek inputs declare explicit accessible names', () => {
    assert.match(controlBlock('setCell', 'const toValue'), /setCell\.setAttribute\(['"]aria-label['"]\s*,\s*['"]Set cell['"]\)/);
    assert.match(controlBlock('toValue', 'const byCell'), /toValue\.setAttribute\(['"]aria-label['"]\s*,\s*['"]Target value['"]\)/);
    assert.match(controlBlock('byCell', 'const run'), /byCell\.setAttribute\(['"]aria-label['"]\s*,\s*['"]By changing cell['"]\)/);
});

test('no bare placeholder-only Goal Seek input remains', () => {
    const body = goalSeekBody();
    // On the unfixed source each placeholder line is immediately followed by
    // the value/next-control line; the aria-label must now sit in between.
    assert.doesNotMatch(body, /setCell\.placeholder\s*=\s*['"]Set cell \(formula\)['"];\s*\n\s*setCell\.value/);
    assert.doesNotMatch(body, /toValue\.placeholder\s*=\s*['"]To value['"];\s*\n\s*toValue\.value/);
    assert.doesNotMatch(body, /byCell\.placeholder\s*=\s*['"]By changing cell['"];\s*\n\s*const run/);
});
