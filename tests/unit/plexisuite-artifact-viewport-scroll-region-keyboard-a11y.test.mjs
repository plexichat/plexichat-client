// A11y: the PlexiSuite launcher's virtualized artifact viewport is a
// height-bounded scroll region (max-height:70vh; overflow-y:auto) that mounts
// only the visible window of document cards, bracketed by spacers that
// preserve scroll height. The container had no keyboard focus and no
// accessible name, so keyboard and AT users could not scroll or identify the
// off-screen library rows. Scalar/attribute assertions only; no happy-dom
// DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/suite/launcher/domain-items.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/suite/launcher.css', import.meta.url);

test('virtualized artifact viewport is keyboard focusable and named', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const match = source.match(/viewport\.className = 'plexisuite-artifact-viewport';[\s\S]{0,400}?mountVirtualList\(viewport,/);
    assert.ok(match, 'the virtualized artifact viewport container must be rendered');
    const block = match[0];
    assert.match(block, /viewport\.setAttribute\('tabindex',\s*'0'\)/, 'scroll container must be in the Tab order');
    assert.match(block, /viewport\.setAttribute\('role',\s*'region'\)/, 'scroll container must expose region semantics');
    assert.match(block, /viewport\.setAttribute\('aria-label',\s*'Artifact documents'\)/, 'scroll container must have an accessible name');
});

test('virtualized artifact viewport remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexisuite-artifact-viewport\s*\{[^}]*max-height:\s*70vh[^}]*overflow-y:\s*auto/,
        'the viewport must keep its height-bounded scroll viewport',
    );
});
