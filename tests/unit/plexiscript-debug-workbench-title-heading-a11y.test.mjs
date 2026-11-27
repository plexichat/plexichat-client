// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScript "Debug
// workbench" overlay titled itself with a bare <strong>. A <strong> carries
// no heading semantics, so screen-reader heading navigation could not reach
// the panel title, unlike every sibling PlexiScript overlay head (the VCS
// panels and the Stash picker), which declares role=heading / aria-level=2.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/plexiscript/debug-workbench.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

test('PlexiScript debug workbench title exposes level-2 heading semantics', () => {
    const s = src();
    assert.ok(s.includes('<strong role="heading" aria-level="2">Debug workbench</strong>'),
        'workbench title must declare role=heading aria-level=2');
});

test('bare <strong> debug workbench title does not remain', () => {
    const s = src();
    assert.ok(!s.includes('<strong>Debug workbench</strong>'),
        'bare title with no heading semantics must not remain');
});

test('workbench panel structure and heading level match sibling overlay heads', () => {
    const s = src();
    assert.ok(s.includes("panel.className = 'plexiscript-overlay plexiscript-debug-workbench'"),
        'overlay panel class is preserved');
    assert.ok(s.includes("panel.id = 'plexiscript-debug-workbench'"), 'panel id is preserved');
    assert.ok(s.includes('class="plexiscript-overlay-head"'), 'head styling hook is preserved');
    assert.ok(s.includes('aria-label="Close debug workbench"'), 'close control keeps its accessible name');
    assert.ok(s.includes('role="heading" aria-level="2">Debug workbench'),
        'heading level 2 matches the sibling PlexiScript overlay-head convention');
});
