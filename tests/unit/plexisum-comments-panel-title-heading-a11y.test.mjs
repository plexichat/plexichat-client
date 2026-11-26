// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSum cell-comments
// panel is a role="dialog" whose visible title was a bare <strong>. A
// screen-reader user could not reach that title through heading navigation.
// Give it role=heading (level 2). Scalar source assertions only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url);

function commentsPanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('async function openCommentsPanel()');
    assert.ok(start >= 0, 'panels-views.js must define openCommentsPanel');
    const end = src.indexOf('function openSheetMenu(', start + 1);
    assert.ok(end > start, 'openCommentsPanel body must be bounded');
    return src.slice(start, end);
}

test('comments panel keeps its dialog role and accessible name', () => {
    const body = commentsPanelBody();
    assert.match(body, /panel\.setAttribute\(['"]role['"]\s*,\s*['"]dialog['"]\)/,
        'panel keeps its dialog role');
    assert.match(body, /setAttribute\(['"]aria-label['"]\s*,\s*['"]Cell comments['"]\)/,
        'panel keeps its accessible name');
});

test('comments panel visible title exposes level-2 heading semantics', () => {
    const body = commentsPanelBody();
    assert.match(
        body,
        /<strong\s+role=["']heading["']\s+aria-level=["']2["']\s*>\s*Comments\s*<\/strong>/,
        'visible <strong> title must declare role=heading and aria-level=2');
    assert.doesNotMatch(
        body,
        /<strong>\s*Comments\s*<\/strong>/,
        'bare <strong> title must not remain');
});
