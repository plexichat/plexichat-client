/**
 * Text attachment preview: long lines must wrap inside the clipped card.
 *
 * MessageRenderer renders a text attachment's first lines inside
 * `<pre class="text-preview-content">`. A `<pre>` keeps its UA default
 * `white-space: pre`, so one long user-supplied line (minified JSON, base64
 * blob, log) stays at full intrinsic width. `.attachment` clips its contents
 * (`max-width: 400px; overflow: hidden`), so the tail was unreachable at
 * narrow widths (WCAG 1.4.10).
 *
 * Fix: scope `white-space: pre-wrap` + `overflow-wrap: anywhere` to
 * `.attachment-text .text-preview-content` so long lines break inside the
 * card while the preview's own line breaks/indentation are preserved.
 * Scalar CSS-text assertions only; the stylesheet is read as text and rule
 * bodies are compared as strings. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Declaration body of a rule whose selector list contains `selector`. */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /(^|\})([^{}]+)\{([\s\S]*?)\}/gm;
    let match;
    while ((match = re.exec(plain)) !== null) {
        const selectors = match[2].split(',').map(s => s.trim());
        if (selectors.includes(selector)) return match[3];
    }
    assert.fail(`missing CSS rule containing selector: ${selector}`);
}

const PREVIEW = '.attachment-text .text-preview-content';

test('text preview wraps long lines instead of clipping their tail', () => {
    const block = blockFor(PREVIEW);
    assert.match(block, /white-space:\s*pre-wrap\b/, 'keep line breaks but wrap long lines');
    assert.match(block, /overflow-wrap:\s*anywhere\b/, 'break unbroken tokens inside the card');
    assert.doesNotMatch(block, /white-space:\s*nowrap\b/, 'nowrap would keep the line wider than the card');
});

test('clipped card and already-fixed attachment surfaces are preserved', () => {
    assert.match(blockFor('.attachment'), /overflow:\s*hidden\b/, 'card keeps clipping its contents');
    assert.match(
        blockFor('.attachment-text .text-preview-header'),
        /display:\s*flex\b/,
        'non-footer filename row stays flex (UI-5r6 fix preserved)',
    );
    assert.match(blockFor('.attachment-name'), /min-width:\s*0\b/, 'filename shrink rule stays');
});
