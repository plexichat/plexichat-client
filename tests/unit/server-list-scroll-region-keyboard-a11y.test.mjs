// A11y: #server-list is the server rail's height-bounded scroll viewport
// (.server-list { flex: 1; overflow-y: auto }). Off-screen servers are
// reachable only by scrolling, so the container must be keyboard-focusable
// and expose a region role/name. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML_PATH = new URL('../../src/app.html', import.meta.url);
const CSS_PATH = new URL('../../src/css/layout/sidebar.css', import.meta.url);

test('server list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(HTML_PATH, 'utf8');
    const match = source.match(/<div\b[^>]*\bid="server-list"[^>]*>/s);
    assert.ok(match, 'the #server-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Servers"/, 'scroll container must have an accessible name');
});

test('server list remains a real vertical scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.server-list\s*\{[^}]*overflow-y:\s*auto/,
        'the server list must keep its own vertical scroll viewport',
    );
});
