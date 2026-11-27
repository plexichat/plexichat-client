// A11y: the PlexiSum Validation panel's .plexisum-val-preview is a
// height-bounded scroll viewport (overflow:auto; max-height:220px), sharing
// its viewport rules with .plexisum-cf-preview. Unlike the conditional-format
// preview, the validation preview had no keyboard focus and no accessible
// name, so its scrolled-off status content was unreachable by keyboard and
// invisible to assistive tech. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/suite/plexisum.css', import.meta.url);

test('validation preview scroll container is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/preview\.className = 'plexisum-val-preview';[\s\S]{0,1200}?body\.appendChild\(preview\);/);
    assert.ok(match, 'the validation preview scroll container must be rendered');
    const block = match[0];
    assert.match(block, /preview\.setAttribute\('tabindex',\s*'0'\)/, 'scroll container must be in the Tab order');
    assert.match(block, /preview\.setAttribute\('role',\s*'region'\)/, 'scroll container must expose region semantics');
    assert.match(block, /preview\.setAttribute\('aria-label',\s*'Validation preview'\)/, 'scroll container must have an accessible name');
});

test('validation preview remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexisum-cf-preview,\s*\.plexisum-val-preview\s*\{[^}]*max-height:\s*220px[^}]*overflow:\s*auto/,
        'the validation preview must keep its height-bounded scroll viewport',
    );
});
