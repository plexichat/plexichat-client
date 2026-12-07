// A11y: the PlexiSum Print Layout panel's .plexisum-print-preview is a
// height-bounded scroll viewport (overflow:auto; max-height:280px). Off-screen
// page content is reachable only by scrolling, so the container must be
// keyboard-focusable and expose a role/name so assistive tech can identify it.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/suite/plexisum.css', import.meta.url);

test('print preview scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/preview\.className = 'plexisum-print-preview';[\s\S]{0,600}?body\.appendChild\(preview\);/);
    assert.ok(match, 'the print preview scroll container must be rendered');
    const block = match[0];
    assert.match(block, /preview\.setAttribute\('tabindex',\s*'0'\)/, 'scroll container must be in the Tab order');
    assert.match(block, /preview\.setAttribute\('role',\s*'region'\)/, 'scroll container must expose region semantics');
    assert.match(block, /preview\.setAttribute\('aria-label',\s*'Print preview'\)/, 'scroll container must have an accessible name');
});

test('print preview remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexisum-print-preview\s*\{[^}]*max-height:\s*280px[^}]*overflow:\s*auto/,
        'the print preview must keep its height-bounded scroll viewport',
    );
});
