// Accessibility regression (WCAG 1.3.1 / 3.3.2 / 4.1.2): the PlexiSum cell
// comments panel's comment <textarea> had only a placeholder ("Write a
// comment…") and no programmatic label. A placeholder is not a reliable
// accessible name: it disappears as soon as the user types and is ignored by
// several screen readers, leaving the field effectively unlabelled. The
// textarea now declares an explicit aria-label. Scalar/source assertions only
// -- no happy-dom DOM deep-diff (see scripts/run-node-test.mjs for why that
// is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/suite/apps/plexisum/workspace/panels-views.js', import.meta.url);

function commentsPanelBody() {
    const src = readFileSync(SRC, 'utf8');
    const start = src.indexOf('function openCommentsPanel(');
    assert.ok(start >= 0, 'panels-views.js must define openCommentsPanel');
    const end = src.indexOf('function openSheetMenu(', start + 1);
    assert.ok(end > start, 'openCommentsPanel body must be bounded by openSheetMenu');
    return src.slice(start, end);
}

const TEXTAREA = /<textarea\s+class="comment-body"[^>]*><\/textarea>/;

test('comments panel still renders the comment textarea with its placeholder hint', () => {
    const m = commentsPanelBody().match(TEXTAREA);
    assert.ok(m, 'comment textarea still rendered');
    assert.match(m[0], /placeholder="Write a comment…"/, 'placeholder hint preserved');
});

test('comment textarea declares an explicit accessible name', () => {
    const m = commentsPanelBody().match(TEXTAREA);
    assert.ok(m, 'comment textarea rendered');
    assert.match(m[0], /aria-label="Comment"/, 'textarea must be named, not placeholder-only');
});

test('no placeholder-only comment textarea remains', () => {
    const body = commentsPanelBody();
    assert.doesNotMatch(
        body,
        /<textarea class="comment-body" rows="3" placeholder="Write a comment…"><\/textarea>/,
        'bare textarea without aria-label must not remain',
    );
});
