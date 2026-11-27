// A11y regression: openMailMergePopover() writes dynamic result/status copy
// into `.plexiscribe-mailmerge-result` via textContent/innerHTML —
// "Invalid JSON.", "No rows parsed. Paste CSV or JSON first.", and the
// "N row(s). Fields: ..." preview meta. The container was a named, focusable
// region but had no live-region semantics, so those result messages were
// never announced. Scalar/source assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const JS_PATH = new URL('../../src/js/plexiscribe/toolbar/popovers.js', import.meta.url);

function mailMergeBlock(source) {
    const fn = source.indexOf('export function openMailMergePopover');
    assert.ok(fn >= 0, 'expected the Mail merge popover in popovers.js');
    const start = source.indexOf('var result = document.createElement("div");', fn);
    assert.ok(start >= 0, 'mail merge result container must be rendered');
    const endToken = 'container.appendChild(result);';
    const end = source.indexOf(endToken, start);
    assert.ok(end > start, 'result container block must be bounded');
    return source.slice(start, end + endToken.length);
}

test('mail merge result container is a polite live region', async () => {
    const block = mailMergeBlock(await readFile(JS_PATH, 'utf8'));
    assert.match(
        block,
        /result\.setAttribute\("aria-live",\s*"polite"\)/,
        'dynamic mail merge results must be announced politely',
    );
});

test('mail merge result keeps region role, name, and keyboard focus stop', async () => {
    const block = mailMergeBlock(await readFile(JS_PATH, 'utf8'));
    assert.match(block, /result\.setAttribute\("role",\s*"region"\)/, 'region role retained');
    assert.match(block, /result\.setAttribute\("aria-label",\s*"Mail merge results"\)/, 'accessible name retained');
    assert.match(block, /result\.setAttribute\("tabindex",\s*"0"\)/, 'keyboard focus stop retained');
});

test('mail merge dynamic feedback copy is written to the live region', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    assert.equal(source.indexOf('result.textContent = "Invalid JSON.";') !== -1, true,
        'invalid JSON feedback is written to the announced region');
    assert.equal(source.indexOf('result.textContent = "No rows parsed. Paste CSV or JSON first.";') !== -1, true,
        'no-rows feedback is written to the announced region');
});
