// A11y: .plexiscript-commit-list on the PlexiScript "Local version control"
// overlay is the height-bounded scroll viewport (parent max-height: 70vh,
// overflow-y: auto) for the commit history. Off-screen commits are reachable
// only by scrolling, so the container must be keyboard-focusable and expose a
// role/name so assistive tech can identify it. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscript/vcs-panel.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/plexiscript.css', import.meta.url);

test('commit list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/list\.className = "plexiscript-commit-list";([\s\S]*?)panel\.appendChild\(list\);/);
    assert.ok(match, 'the .plexiscript-commit-list scroll container must be created');
    const attrs = match[1];
    assert.match(attrs, /setAttribute\("tabindex",\s*"0"\)/, 'scroll container must be in the Tab order');
    assert.match(attrs, /setAttribute\("role",\s*"region"\)/, 'scroll container must expose region semantics');
    assert.match(attrs, /setAttribute\("aria-label",\s*"[^"]+"\)/, 'scroll container must have an accessible name');
});

test('commit list remains a real scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexiscript-commit-list\s*\{[^}]*overflow-y:\s*auto/,
        'the commit list must keep its scroll viewport',
    );
});
