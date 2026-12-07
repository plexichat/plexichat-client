// Accessibility regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the PlexiSum "Solver"
// panel in src/js/suite/apps/plexisum/workspace/panels-data.js rendered four
// inputs (objective cell, variable cells, lower bounds, upper bounds) with
// only their placeholders as accessible names. No <label>, aria-label or
// aria-labelledby was associated, so assistive tech announced only a hint that
// vanishes once the user types. Each input now declares an explicit aria-label.
// Scalar / source assertions only -- no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is unsafe here). These assertions fail
// on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);

function solverPanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('function openSolverPanel(');
    assert.ok(start >= 0, 'panels-data.js must define openSolverPanel');
    const end = src.indexOf('function openDataTablePanel(', start + 1);
    assert.ok(end > start, 'openSolverPanel body must be bounded by openDataTablePanel');
    return src.slice(start, end);
}

const FIELDS = [
    { varName: 'objectiveCell', placeholder: 'Objective cell (formula)', label: 'Objective cell' },
    { varName: 'variables', placeholder: 'Variable cells (comma separated, e.g. B1, B2)', label: 'Variable cells' },
    { varName: 'lower', placeholder: 'Lower bounds (optional, comma separated)', label: 'Lower bounds' },
    { varName: 'upper', placeholder: 'Upper bounds (optional, comma separated)', label: 'Upper bounds' },
];

test('solver panel keeps each input placeholder hint', () => {
    const body = solverPanelBody();
    for (const { varName, placeholder } of FIELDS) {
        assert.ok(
            body.includes(`${varName}.placeholder = '${placeholder}';`),
            `${varName} must keep its placeholder hint`,
        );
    }
});

test('every solver panel input declares an explicit accessible name', () => {
    const body = solverPanelBody();
    for (const { varName, label } of FIELDS) {
        assert.ok(
            body.includes(`${varName}.setAttribute('aria-label', '${label}');`),
            `${varName} must be named, not placeholder-only`,
        );
    }
});

test('no placeholder-only solver panel input remains', () => {
    const body = solverPanelBody();
    for (const { varName, placeholder } of FIELDS) {
        const needle = `${varName}.placeholder = '${placeholder}';`;
        const idx = body.indexOf(needle);
        assert.ok(idx >= 0, `${needle} must be present`);
        const window = body.slice(idx, idx + needle.length + 160);
        assert.ok(
            window.includes("setAttribute('aria-label'"),
            `${varName} must carry an aria-label next to its placeholder`,
        );
    }
});
