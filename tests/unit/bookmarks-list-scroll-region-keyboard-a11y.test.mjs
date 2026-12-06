// A11y: #bookmarks-list is the height-bounded scroll viewport
// (max-height: 60vh; overflow-y: auto) for the windowed bookmarks list in the
// Bookmarks dialog, rendered by src/js/features/bookmarks.js. Off-screen rows
// are reachable only by scrolling, so the container must be keyboard-focusable
// and expose a region role/name. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/features/bookmarks.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/bookmarks.css', import.meta.url);

test('bookmarks list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/<div\b[^>]*\bid="bookmarks-list"[^>]*>/s);
    assert.ok(match, 'the #bookmarks-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Bookmarks"/, 'scroll container must have an accessible name');
});

test('bookmarks list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /#bookmarks-list\.feature-list\s*\{[^}]*max-height:\s*60vh[^}]*overflow-y:\s*auto/,
        'the bookmarks list must keep its own height-bounded scroll viewport',
    );
});
