// Accessibility regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the PlexiSum "Data
// table" panel inputs (formula cell, input cell, row input cell, column input
// cell) were created with only a placeholder as their label. No <label>,
// aria-label or aria-labelledby was associated, so a screen reader announced a
// hint that disappears as soon as the user types. Each input now declares an
// explicit aria-label. Scalar/source assertions only -- no happy-dom DOM
// deep-diff (see scripts/run-node-test.mjs for why that is unsafe here).
// These assertions fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);

function dataTablePanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('function openDataTablePanel(');
    assert.ok(start >= 0, 'panels-data.js must define openDataTablePanel');
    const end = src.indexOf('\n    function ', start + 1);
    assert.ok(end > start, 'openDataTablePanel body must be bounded by the next function');
    return src.slice(start, end);
}

const FIELDS = [
    { varName: 'formulaCell', placeholder: 'Formula cell' },
    { varName: 'inputCell', placeholder: 'Input cell' },
    { varName: 'rowInput', placeholder: 'Row input cell' },
    { varName: 'colInput', placeholder: 'Column input cell' },
];

test('data table panel keeps each cell input placeholder hint', () => {
    const body = dataTablePanelBody();
    for (const { varName, placeholder } of FIELDS) {
        assert.match(body, new RegExp(`${varName}\\.placeholder = '${placeholder}'`));
    }
});

test('every data table cell input declares an explicit accessible name', () => {
    const body = dataTablePanelBody();
    for (const { varName, placeholder } of FIELDS) {
        assert.match(
            body,
            new RegExp(`${varName}\\.setAttribute\\('aria-label', '${placeholder}'\\)`),
            `${varName} must be named, not placeholder-only`,
        );
    }
});

test('no placeholder-only data table cell input remains', () => {
    const body = dataTablePanelBody();
    for (const { varName, placeholder } of FIELDS) {
        const needle = `${varName}.placeholder = '${placeholder}';`;
        const idx = body.indexOf(needle);
        assert.ok(idx >= 0, `${needle} must be present`);
        const window = body.slice(idx, idx + needle.length + 160);
        assert.match(
            window,
            /setAttribute\('aria-label'/,
            `${varName} must carry an aria-label next to its placeholder`,
        );
    }
});
