// A11y: the PlexiSum Conditional Format panel's .plexisum-cf-preview is a
// height-bounded scroll viewport (overflow:auto; max-height:220px). Its
// preview table has no focusable cells, so off-screen rows are reachable only
// by scrolling; the container must be keyboard-focusable and expose a
// role/name so assistive tech can identify it. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/suite/plexisum.css', import.meta.url);

test('conditional-format preview scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/preview\.className = 'plexisum-cf-preview';[\s\S]{0,400}?body\.appendChild\(preview\);/);
    assert.ok(match, 'the conditional-format preview scroll container must be rendered');
    const block = match[0];
    assert.match(block, /preview\.setAttribute\('tabindex',\s*'0'\)/, 'scroll container must be in the Tab order');
    assert.match(block, /preview\.setAttribute\('role',\s*'region'\)/, 'scroll container must expose region semantics');
    assert.match(block, /preview\.setAttribute\('aria-label',\s*'Conditional format preview'\)/, 'scroll container must have an accessible name');
});

test('conditional-format preview remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexisum-cf-preview,\s*\.plexisum-val-preview\s*\{[^}]*max-height:\s*220px[^}]*overflow:\s*auto/,
        'the preview must keep its height-bounded scroll viewport',
    );
});
