// A11y: #channel-list is the channel sidebar's height-bounded scroll viewport
// (.channel-list { flex: 1; overflow-y: auto }). Off-screen channels are
// reachable only by scrolling, so the container must be keyboard-focusable
// and expose a region role/name. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML_PATH = new URL('../../src/app.html', import.meta.url);
const CSS_PATH = new URL('../../src/css/layout/sidebar.css', import.meta.url);

test('channel list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(HTML_PATH, 'utf8');
    const match = source.match(/<div\b[^>]*\bid="channel-list"[^>]*>/s);
    assert.ok(match, 'the #channel-list scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\brole="region"/, 'scroll container must expose region semantics');
    assert.match(tag, /\baria-label="Channels"/, 'scroll container must have an accessible name');
});

test('channel list remains a real vertical scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.channel-list\s*\{[^}]*overflow-y:\s*auto/,
        'the channel list must keep its own vertical scroll viewport',
    );
});
