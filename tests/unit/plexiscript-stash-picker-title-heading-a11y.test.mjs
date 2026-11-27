// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScript "Open from
// PlexiStash" overlay picker titled itself with a bare <span>. A <span> carries
// no heading semantics, so screen-reader heading navigation could not reach the
// panel title, unlike every sibling PlexiScript overlay head (e.g. the VCS
// panels), which declares role=heading / aria-level=2. Scalar source assertions
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/plexiscript/project-files.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

test('PlexiScript Stash picker title exposes level-2 heading semantics', () => {
    const s = src();
    assert.ok(s.includes('<span role="heading" aria-level="2">Open from PlexiStash</span>'),
        'picker title must declare role=heading aria-level=2');
});

test('bare <span> Stash picker title does not remain', () => {
    const s = src();
    assert.ok(!s.includes('<span>Open from PlexiStash</span>'),
        'bare title with no heading semantics must not remain');
});

test('picker panel structure, id and close control are preserved', () => {
    const s = src();
    assert.ok(s.includes('panel.className = "plexiscript-overlay plexiscript-stash-picker"'),
        'overlay panel class is preserved');
    assert.ok(s.includes('panel.id = "plexiscript-stash-picker"'), 'panel id is preserved');
    assert.ok(s.includes('head.className = "plexiscript-overlay-head"'),
        'head styling hook is preserved');
    assert.ok(s.includes('aria-label", "Close PlexiStash picker"'),
        'close control keeps its accessible name');
    assert.ok(s.includes('role="heading" aria-level="2">Open from PlexiStash'),
        'heading level 2 matches the sibling PlexiScript overlay-head convention');
});
