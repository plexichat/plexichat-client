// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum "Column filters"
// side panel is a role="dialog" whose visible title was a bare <strong>, while
// its sibling "Comments" panel in the same file already exposes a level-2
// heading. Screen-reader users could not reach the Column filters title through
// heading navigation. Scalar source assertions only -- no DOM deep-diff.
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
    return src.slice(start, end);
}

test('column filters panel keeps its dialog role and accessible name', () => {
    const body = filterPanelBody();
    assert.match(body, /panel\.setAttribute\(['"]role['"]\s*,\s*['"]dialog['"]\)/,
        'panel keeps its dialog role');
    assert.match(body, /setAttribute\(['"]aria-label['"]\s*,\s*['"]Column filters['"]\)/,
        'panel keeps its accessible name');
});

test('column filters panel visible title exposes level-2 heading semantics', () => {
    const body = filterPanelBody();
    assert.match(
        body,
        /<strong\s+role=["']heading["']\s+aria-level=["']2["']\s*>\s*Column filters/,
        'visible <strong> title must declare role=heading and aria-level=2');
    assert.doesNotMatch(body, /<strong>\s*Column filters/,
        'bare <strong> title must not remain');
});

test('column filters heading level matches its comments sibling', () => {
    const src = readFileSync(SRC, 'utf8');
    assert.match(src,
        /<strong\s+role=["']heading["']\s+aria-level=["']2["']\s*>\s*Comments\s*<\/strong>/,
        'sibling panel title is a level-2 heading');
    const body = filterPanelBody();
    assert.match(body, /aria-level=["']2["']/,
        'column filters panel title must be level 2 like its sibling');
    assert.doesNotMatch(body, /aria-level=["'](?:1|3|4|5|6)["']/,
        'no mismatched heading level in the column filters panel');
});
