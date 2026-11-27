// A11y: #scheduled-messages-list is the height-bounded scroll viewport
// (max-height: 60vh; overflow-y: auto) for the windowed scheduled-messages
// list in the Scheduled Messages dialog, rendered by src/js/features/scheduled.js.
// Off-screen rows are reachable only by scrolling, so the container must be
// keyboard-focusable and expose a region role/name. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/features/scheduled.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/bookmarks.css', import.meta.url);

test('scheduled messages list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/<div\b[^>]*\bid="scheduled-messages-list"[^>]*>/s);
    assert.ok(match, 'the #scheduled-messages-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Scheduled messages"/, 'scroll container must have an accessible name');
});

test('scheduled messages list remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /#scheduled-messages-list\.feature-list\s*\{[^}]*max-height:\s*60vh[^}]*overflow-y:\s*auto/,
        'the scheduled messages list must keep its own height-bounded scroll viewport',
    );
});
