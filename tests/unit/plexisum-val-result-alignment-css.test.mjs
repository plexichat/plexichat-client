/**
 * PlexiSum validation preview: the verdict must not shift the result text.
 *
 * openValidationPanel() (src/js/suite/apps/plexisum/workspace/panels-formatting.js)
 * builds one .plexisum-val-preview holding a "Test value" label/.plexisum-val-test
 * above a single .plexisum-val-result status region. renderResult() toggles
 * `.is-valid` / `.is-invalid` on that region as the test value changes. The
 * base rule is border-free, but both verdict rules carried a 3px `border-left`.
 * With the global box-sizing:border-box that border consumed the first 3px of
 * the status region's content box, so the verdict text jumped 3px right of the
 * label it answers the moment a verdict appeared.
 *
 * Paint the same themed bar as a layout-neutral inset box-shadow: the
 * --success / --error ink is preserved and the text keeps its column in every
 * state. Scalar CSS-text and JS-source assertions only; no DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8',
);
const PANEL_JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url), 'utf8',
);

/** Declaration body of the first exact `selector { ... }` rule (comments stripped). */
function ruleBody(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule in plexisum.css`);
    return m[2];
}

test('non-vacuity: neutral result is border-free and JS toggles verdict classes', () => {
    const base = ruleBody('.plexisum-val-result');
    assert.match(base, /padding:\s*var\(--space-xs\) var\(--space-sm\)\s*;/, 'base padding preserved');
    assert.doesNotMatch(base, /border-left\s*:/, 'neutral result has no left border');
    assert.match(PANEL_JS, /classList\.toggle\('is-valid', outcome\.valid\)/, 'valid class is live');
    assert.match(PANEL_JS, /classList\.toggle\('is-invalid', !outcome\.valid\)/, 'invalid class is live');
});

for (const [selector, token] of [
    ['.plexisum-val-result.is-valid', '--success'],
    ['.plexisum-val-result.is-invalid', '--error'],
]) {
    test(`${selector} paints its bar without shifting the status text`, () => {
        const body = ruleBody(selector);
        assert.doesNotMatch(
            body, /border-left\s*:/,
            `${selector} must not use a layout-affecting left border`,
        );
        assert.match(
            body, new RegExp(`box-shadow:\\s*inset 3px 0 0 var\\(${token}\\)\\s*;`),
            `${selector} must paint the bar as a layout-neutral inset shadow`,
        );
        assert.match(
            body, new RegExp(`color:\\s*var\\(${token}\\)\\s*;`),
            `${selector} must keep its token-backed verdict ink`,
        );
        assert.doesNotMatch(
            body, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
            `${selector} must not introduce a colour literal`,
        );
    });
}
