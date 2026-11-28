/**
 * WCAG 1.4.10 reflow guard for Plexiscribe mail-merge record previews.
 *
 * openMailMergePopover() renders each merged record's document text (derived
 * from the user's editor content and the pasted CSV/JSON data source) as a
 * text node into `<div class="plexiscribe-mailmerge-preview">`, nested in
 * `.plexiscribe-mailmerge-result` — a height-bounded (200px) scroll viewport
 * inside the 320px-wide `.plexiscribe-popover`. The preview used
 * `white-space: pre-wrap` (preserving the user's line breaks/indentation) but
 * had no word-breaking rule: one long unbroken token in the pasted data (a
 * URL, base64 blob or minified value) kept its min-content width, widened the
 * preview past the popover and was unreachable because the result viewport
 * only scrolls vertically. `overflow-wrap: anywhere` breaks such tokens
 * inside the viewport while preserving line breaks; no `<pre>`/code-block
 * rule is changed. Scalar CSS-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS_PATH = fileURLToPath(new URL('../../src/css/features/plexiscribe.css', import.meta.url));
const css = fs.readFileSync(CSS_PATH, 'utf8');

/** Declaration body of the rule with this exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

const PREVIEW = '.plexiscribe-mailmerge-preview';

test('mail-merge preview preserves user line breaks but wraps long tokens', () => {
    const block = blockFor(PREVIEW);
    assert.match(block, /white-space:\s*pre-wrap\b/, 'user line breaks/indentation must stay intact');
    assert.match(block, /overflow-wrap:\s*anywhere\b/, 'unbroken tokens must break inside the narrow popover');
    assert.doesNotMatch(
        block,
        /white-space:\s*(?:nowrap|pre)\s*;/,
        'pre/nowrap would keep the token at full intrinsic width',
    );
});

test('narrow scroll viewport and code-block semantics are preserved', () => {
    const result = blockFor('.plexiscribe-mailmerge-result');
    assert.match(result, /max-height:\s*200px\b/, 'height-bounded viewport stays');
    assert.match(result, /overflow-y:\s*auto\b/, 'vertical scroll stays');
    assert.match(blockFor('.plexiscribe-popover'), /width:\s*320px\b/, 'popover stays narrow');
    assert.match(blockFor('.plexiscribe-mailmerge-preview-label'), /font-weight:\s*600\b/, 'record label styling untouched');
});
