// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum "Data validation"
// side panel is a role="dialog" whose visible title was a bare <strong>, while
// its sibling "Conditional formatting" panel in the same file already exposes
// a level-2 heading. Screen-reader users could not reach the data-validation
// title through heading navigation. Scalar source assertions only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url);

function validationPanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('async function openValidationPanel()');
    assert.ok(start >= 0, 'panels-formatting.js must define openValidationPanel');
    const end = src.indexOf('Object.assign(api,', start);
    assert.ok(end > start, 'openValidationPanel body must be bounded');
    return src.slice(start, end);
}

test('data validation panel keeps its dialog role and accessible name', () => {
    const body = validationPanelBody();
    assert.match(body, /panel\.setAttribute\(['"]role['"]\s*,\s*['"]dialog['"]\)/,
        'panel keeps its dialog role');
    assert.match(body, /setAttribute\(['"]aria-label['"]\s*,\s*['"]Data validation rules['"]\)/,
        'panel keeps its accessible name');
});

test('data validation panel visible title exposes level-2 heading semantics', () => {
    const body = validationPanelBody();
    assert.match(
        body,
        /<strong\s+role=["']heading["']\s+aria-level=["']2["']\s*>\s*Data validation\s*<\/strong>/,
        'visible <strong> title must declare role=heading and aria-level=2');
    assert.doesNotMatch(body, /<strong>\s*Data validation\s*<\/strong>/,
        'bare <strong> title must not remain');
});

test('data validation panel heading level matches its conditional-formatting sibling', () => {
    const src = readFileSync(SRC, 'utf8');
    assert.match(src,
        /<strong\s+role=["']heading["']\s+aria-level=["']2["']\s*>\s*Conditional formatting\s*<\/strong>/,
        'sibling panel title is a level-2 heading');
    const body = validationPanelBody();
    assert.match(body, /aria-level=["']2["']/,
        'data validation panel title must be level 2 like its sibling');
    assert.doesNotMatch(body, /aria-level=["'](?:1|3|4|5|6)["']/,
        'no mismatched heading level in the data validation panel');
});
