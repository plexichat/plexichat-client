/**
 * Regression: the PlexiSum data-validation form error is error copy, so its
 * live region must be assertive. The panel markup declared role="alert"
 * (implicitly assertive) but then explicitly set aria-live="polite", which
 * overrides that implicit urgency. Screen-reader users therefore only heard
 * a rejected validation rule after whatever they were currently reading -
 * the same misapplied urgency as the other aria-policy regressions.
 *
 * The assertions stay scalar/boolean on purpose: this checks the live-region
 * declaration directly and never deep-diffs happy-dom nodes
 * (see scripts/run-node-test.mjs for why that is dangerous here). The
 * caller-supplied error copy and the panel's per-open lifecycle are untouched.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SOURCE = new URL(
    '../../src/js/suite/apps/plexisum/workspace/panels-formatting.js',
    import.meta.url,
);
const source = fs.readFileSync(SOURCE, 'utf8');

const declaration = () => source.match(
    /<div class="plexisum-val-form-error" role="([^"]+)" aria-live="([^"]+)"><\/div>/,
);

test('the validation form error is an assertive alert, not polite status', () => {
    const match = declaration();
    assert.ok(match, 'the validation form error live region is declared');
    assert.equal(match[1], 'alert', 'error copy keeps the alert role');
    assert.equal(match[2], 'assertive',
        'an explicit polite aria-live must not downgrade role=alert');
});

test('the fix touches only the aria-live declaration, not the error copy', () => {
    // i18n / copy isolation: the region is filled from validationFormIssues()
    // via textContent, so swapping urgency must not rewrite that wiring.
    assert.ok(source.includes('formError.textContent = issues.join(\' \')'),
        'form error copy is still passed through verbatim');
});
