// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash empty-state
// panels (no items, no search matches, no version history) rendered their
// visible title as a styled <strong> inside a role="status" region with no
// heading semantics, so screen-reader heading navigation could not reach the
// panel title while sibling panels in the same workspace expose level-2
// headings. Give the visible title role=heading (level 2) without changing the
// element or its styling. Assertions are scalar source checks only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const STATES_URL = new URL('../../src/js/suite/apps/plexistash/empty-states.js', import.meta.url);
const WORKSPACE_URL = new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url);

function src(url) {
    return readFileSync(url, 'utf8');
}

function emptyStateTitleBlock() {
    const s = src(STATES_URL);
    const anchor = s.indexOf("const heading = document.createElement('strong')");
    assert.ok(anchor >= 0, 'empty-state title must remain a styled <strong>');
    const start = s.lastIndexOf('const copy = document.createElement', anchor);
    const end = s.indexOf('heading.textContent = config.heading', anchor);
    assert.ok(start >= 0 && end > anchor, 'expected the empty-state copy block');
    return s.slice(start, end);
}

test('PlexiStash empty-state title is a real level-2 heading', () => {
    const block = emptyStateTitleBlock();
    assert.match(block, /heading\.setAttribute\(\s*['"]role['"]\s*,\s*['"]heading['"]\s*\)/,
        'visible panel title must expose heading semantics');
    assert.match(block, /heading\.setAttribute\(\s*['"]aria-level['"]\s*,\s*['"]2['"]\s*\)/,
        'panel title must be level 2 like its sibling panel headings');
});

test('empty-state title keeps its <strong> element and visible text', () => {
    const s = src(STATES_URL);
    assert.match(s, /const heading = document\.createElement\(['"]strong['"]\)/,
        'title element must remain <strong> so appearance is unchanged');
    assert.match(s, /heading\.textContent = config\.heading/,
        'title text must still come from the variant config');
});

test('sibling PlexiStash workspace panel titles stay level-2 headings', () => {
    const s = src(WORKSPACE_URL);
    assert.match(s, /role="heading" aria-level="2">Compare versions</,
        'compare-versions panel title must remain a level-2 heading');
    assert.match(s, /role="heading" aria-level="2">Share /,
        'share panel title must remain a level-2 heading');
});
