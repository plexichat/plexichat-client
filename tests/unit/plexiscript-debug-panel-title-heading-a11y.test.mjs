// Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScript "Debugging"
// debug overlay titled itself with a bare <strong>. That <strong> carried no
// heading semantics, so screen-reader heading navigation could not reach the
// panel title. Its sibling PlexiScript overlays (VCS panels, Stash picker,
// debug workbench) already declare role=heading / aria-level=2 on their titles.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/plexiscript/debug-panel.js', import.meta.url);

function src() {
    return readFileSync(SRC, 'utf8');
}

test('PlexiScript debug panel title exposes level-2 heading semantics', () => {
    const s = src();
    assert.ok(s.includes('title.setAttribute("role", "heading")'),
        'title must declare role=heading');
    assert.ok(s.includes('title.setAttribute("aria-level", "2")'),
        'title must declare aria-level=2, matching sibling PlexiScript overlay heads');
});

test('bare <strong> debug panel title does not remain', () => {
    const s = src();
    assert.ok(!/var title = document\.createElement\("strong"\);\s*title\.textContent = "Debugging";/.test(s),
        'bare title with no heading semantics must not remain');
});

test('debug panel structure and dynamic updater are preserved', () => {
    const s = src();
    assert.ok(s.includes('panel.className = "plexiscript-overlay plexiscript-debug-overlay"'),
        'overlay panel class is preserved');
    assert.ok(s.includes('panel.id = "plexiscript-debug-overlay"'), 'panel id is preserved');
    assert.ok(s.includes('header.className = "plexiscript-debug-header"'), 'head styling hook is preserved');
    assert.ok(s.includes('panel.querySelector(".plexiscript-debug-header strong")'),
        'dynamic title updater still targets the strong in the header');
});
