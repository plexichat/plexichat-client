// A11y: the "Mail merge" popover (src/js/plexiscribe/toolbar/popovers.js)
// renders merged-record previews into `.plexiscribe-mailmerge-result`, a
// height-bounded scroll viewport (max-height:200px; overflow-y:auto). The
// preview blocks are inert text with no focusable descendants, so the
// container was the only possible scroll target: with no tab stop, region
// role or accessible name, keyboard and AT users could not reach or identify
// off-screen records. Scalar/source assertions only; no happy-dom DOM
// deep-diff (see scripts/run-node-test.mjs for why that is unsafe here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscribe/toolbar/popovers.js', import.meta.url);
const CSS_PATH = new URL('../../src/css/features/plexiscribe.css', import.meta.url);

function resultBlock(source) {
    const fn = source.indexOf('export function openMailMergePopover');
    assert.ok(fn >= 0, 'expected the Mail merge popover in popovers.js');
    const start = source.indexOf('var result = document.createElement("div");', fn);
    assert.ok(start >= 0, 'mail merge result scroll container must be rendered');
    const endToken = 'container.appendChild(result);';
    const end = source.indexOf(endToken, start);
    assert.ok(end > start, 'result container block must be bounded');
    return source.slice(start, end + endToken.length);
}

test('mail merge result scroll region is keyboard focusable and named', async () => {
    const block = resultBlock(await readFile(JS_PATH, 'utf8'));
    assert.match(
        block,
        /result\.className\s*=\s*"plexiscribe-mailmerge-result"/,
        'the scroll viewport must keep its class',
    );
    assert.match(
        block,
        /result\.setAttribute\("tabindex",\s*"0"\)/,
        'scroll container must be in the Tab order',
    );
    assert.match(
        block,
        /result\.setAttribute\("role",\s*"region"\)/,
        'scroll container must expose region semantics',
    );
    assert.match(
        block,
        /result\.setAttribute\("aria-label",\s*"Mail merge results"\)/,
        'scroll container must have an accessible name',
    );
});

test('mail merge result remains a real height-bounded scroll viewport', async () => {
    const css = await readFile(CSS_PATH, 'utf8');
    assert.match(
        css,
        /\.plexiscribe-mailmerge-result\s*\{[^}]*max-height:\s*200px[^}]*overflow-y:\s*auto/,
        'the result preview must keep its height-bounded scroll viewport',
    );
});
