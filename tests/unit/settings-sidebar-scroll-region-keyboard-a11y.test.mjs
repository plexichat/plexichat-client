// A11y: `.settings-sidebar` (settings.html) is the height-bounded scroll
// viewport for the settings navigation column: layout/sidebar.css gives it
// `overflow-y: auto` because four nav sections + Log Out exceed a short
// desktop viewport. The off-screen links are reachable only by scrolling, so
// the scroll container must be in the Tab order while keeping its accessible
// name. Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const HTML_PATH = new URL('../../src/settings.html', import.meta.url);
const CSS_PATH = new URL('../../src/css/layout/sidebar.css', import.meta.url);

test('settings sidebar scroll container is keyboard focusable and named', async () => {
    const source = await readFile(HTML_PATH, 'utf8');
    const tags = source.match(/<aside\b[^>]*>/g) || [];
    const matched = tags.filter((tag) => /\bclass="[^"]*\bsettings-sidebar\b/.test(tag));
    assert.equal(matched.length, 1, 'exactly one settings sidebar landmark must be rendered');
    const tag = matched[0];
    assert.match(tag, /\btabindex="0"/, 'settings sidebar scroll container must be in the Tab order');
    assert.match(tag, /\baria-label="Settings sidebar"/, 'scroll container must keep its accessible name');
});

test('settings sidebar remains a real vertical scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.settings-sidebar\s*\{[^}]*overflow-y:\s*auto/,
        'the settings sidebar must keep its own vertical scroll viewport',
    );
});
