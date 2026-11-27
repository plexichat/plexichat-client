// A11y: the PlexiScribe "Revision history" panel's version preview
// (.plexiscribe-history-preview) is a height-bounded scroll viewport
// (max-height:40%; overflow:auto). It shows a document snippet plus a list of
// operations, so off-screen preview content is reachable only by scrolling.
// The container had no tab stop, region role or accessible name, so keyboard
// and AT users could not reach or identify it. It is created once in
// history-ui.js's createHistoryPanel(). Scalar/source assertions only; no
// happy-dom DOM deep-diff (see scripts/run-node-test.mjs for why that is unsafe).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/plexiscribe.css', import.meta.url);

function previewBlock(source) {
    const start = source.indexOf("var preview = document.createElement('div');");
    const anchor = start >= 0
        ? start
        : source.indexOf("const preview = document.createElement('div');");
    assert.ok(anchor >= 0, 'the version preview scroll container must be rendered');
    const endToken = 'panel.appendChild(preview);';
    const end = source.indexOf(endToken, anchor);
    assert.ok(end > anchor, 'preview container block must be bounded');
    return source.slice(anchor, end + endToken.length);
}

test('version preview scroll region is keyboard focusable and named', async () => {
    const block = previewBlock(await readFile(JS_PATH, 'utf8'));
    assert.match(
        block,
        /preview\.className\s*=\s*'plexiscribe-history-preview hidden'/,
        'the scroll viewport must keep its class',
    );
    assert.match(
        block,
        /preview\.setAttribute\('tabindex',\s*'0'\)/,
        'scroll container must be in the Tab order',
    );
    assert.match(
        block,
        /preview\.setAttribute\('role',\s*'region'\)/,
        'scroll container must expose region semantics',
    );
    assert.match(
        block,
        /preview\.setAttribute\('aria-label',\s*'Version preview'\)/,
        'scroll container must have an accessible name',
    );
    assert.match(
        block,
        /preview\.setAttribute\('aria-live',\s*'polite'\)/,
        'existing polite live announcement must be preserved',
    );
});

test('version preview remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexiscribe-history-preview\s*\{[^}]*max-height:\s*40%[^}]*overflow:\s*auto/,
        'the preview must keep its height-bounded scroll viewport',
    );
});
