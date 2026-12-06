// A11y: the local PlexiSum viewer's .plexisum-local-grid is a height-bounded
// scroll viewport (overflow:auto; max-height:70vh). Off-screen rows are
// reachable only by scrolling, so the container must be keyboard-focusable and
// expose a role/name so assistive tech can identify it. Scalar/attribute
// assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/apps/plexisum/local-viewer.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/suite/plexisum.css', import.meta.url);

test('local grid scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/const gridWrap = document\.createElement\('div'\);[\s\S]{0,600}?root\.appendChild\(gridWrap\);/);
    assert.ok(match, 'the local grid scroll container must be rendered');
    const block = match[0];
    assert.match(block, /gridWrap\.setAttribute\('tabindex',\s*'0'\)/, 'scroll container must be in the Tab order');
    assert.match(block, /gridWrap\.setAttribute\('role',\s*'region'\)/, 'scroll container must expose region semantics');
    assert.match(block, /gridWrap\.setAttribute\('aria-label',\s*'Spreadsheet grid'\)/, 'scroll container must have an accessible name');
});

test('local grid remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexisum-local-grid\s*\{[^}]*overflow:\s*auto[^}]*max-height:\s*70vh/,
        'the local grid must keep its height-bounded scroll viewport',
    );
});
