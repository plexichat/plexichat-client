// Accessibility regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the PlexiSum
// "Column filters" panel reported an invalid Column entry only through a
// toast. The offending input kept no aria-invalid, no aria-describedby link to
// a visible message, and focus stayed on the "Add filter" button. The failure
// now goes through the shared form-field-errors helper (flag / link / announce
// / focus / clear-on-correction) and the toast copy is unchanged.
// Scalar source/attribute assertions only -- no happy-dom DOM deep-diff
// (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url);

function filterPanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('async function openFilterPanel(');
    assert.ok(start >= 0, 'panels-views.js must define openFilterPanel');
    const end = src.indexOf('Object.assign(api,', start);
    assert.ok(end > start, 'openFilterPanel body must be bounded');
    return { src, body: src.slice(start, end) };
}

test('the Column filters panel reuses the shared field-error helper', () => {
    const { src } = filterPanelBody();
    assert.match(
        src,
        /import\s*\{[^}]*flagFieldError[^}]*\}\s*from\s*['"][^'"]*app\/form-field-errors\.js['"]/,
        'panels-views.js must import the shared field-error helper',
    );
});

test('the filter form renders an announced inline error linked to the Column input', () => {
    const { body } = filterPanelBody();
    assert.match(
        body,
        /<div class="plexisum-filter-form-error"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*><\/div>/,
        'an assertive inline error node must exist in the filter form',
    );
    assert.match(body, /columnError\.id\s*=\s*FILTER_ERROR_ID/, 'the inline error gets a stable id');
    assert.match(body, /columnInput\.id\s*=\s*['"]plexisum-filter-column['"]/, 'the Column input gets a stable id');
});

test('an invalid Column is flagged and linked; the toast copy is kept', () => {
    const { body } = filterPanelBody();
    assert.match(
        body,
        /flagFieldError\(columnInput\.id, FILTER_ERROR_ID, message\)/,
        'a rejected Column must flag, link, announce and focus the offending control',
    );
    assert.ok(
        body.includes("const message = 'Enter a valid column (e.g. B or 2)'"),
        'the actionable reason must stay visible next to the control',
    );
    assert.match(
        body,
        /window\.showToast\(message, 'warning'\)/,
        'the original toast copy and severity must be preserved',
    );
    assert.doesNotMatch(
        body,
        /window\.showToast\(['"]Enter a valid column/,
        'toast-only feedback must no longer be the sole error path',
    );
});

test('a valid Column clears any stale invalid state', () => {
    const { body } = filterPanelBody();
    assert.match(
        body,
        /clearFieldError\(columnInput\.id, FILTER_ERROR_ID\)/,
        'a successful add must clear aria-invalid and the aria-describedby link',
    );
});
