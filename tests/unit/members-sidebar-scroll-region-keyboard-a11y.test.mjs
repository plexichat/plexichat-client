// A11y: `.members-sidebar` (src/app.html, id="members-sidebar") is the
// height-bounded scroll viewport for the windowed member list: members.js
// passes `.closest('.members-sidebar')` as BoundedList's viewportContainer,
// and layout/sidebar.css gives it `overflow-y: auto`. Off-screen members are
// reachable only by scrolling, so the scroll container must be in the Tab
// order while keeping its accessible name. Scalar/attribute assertions only;
// no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML_PATH = new URL('../../src/app.html', import.meta.url);
const CSS_PATH = new URL('../../src/css/layout/sidebar.css', import.meta.url);
const JS_PATH = new URL('../../src/js/members.js', import.meta.url);

test('member list scroll container is keyboard focusable and named', async () => {
    const source = await readFile(HTML_PATH, 'utf8');
    const match = source.match(/<aside\b[^>]*\bid="members-sidebar"[^>]*>/s);
    assert.ok(match, 'the #members-sidebar scroll container must be rendered');
    const tag = match[0];
    assert.match(tag, /\btabindex="0"/, 'scroll container must be in the Tab order');
    assert.match(tag, /\baria-label="Members"/, 'scroll container must have an accessible name');
});

test('member list remains a real vertical scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.members-sidebar\s*\{[^}]*overflow-y:\s*auto/,
        'the member sidebar must keep its own vertical scroll viewport',
    );
});

test('windowed member list keeps using the sidebar as its scroll viewport', async () => {
    const js = await readFile(JS_PATH, 'utf8');
    assert.match(
        js,
        /list\.closest\('\.members-sidebar'\)\s*\|\|\s*list/,
        'BoundedList must keep using the focusable sidebar as its scroll viewport',
    );
});
