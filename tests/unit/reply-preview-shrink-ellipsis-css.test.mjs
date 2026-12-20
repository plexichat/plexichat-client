/**
 * Reply-card truncation guard for `.reply-preview`.
 *
 * `MessageRenderer.createMessageHTML()` builds a `.message-reply-ref` button
 * as a nowrap flex row: a fixed-size icon, a `.reply-author` span and a
 * `.reply-preview` span holding the quoted body. `.reply-preview` carries the
 * complete ellipsis trio (`white-space: nowrap`, `overflow: hidden`,
 * `text-overflow: ellipsis`), but as a flex child its automatic minimum size
 * is the full min-content width of the unbroken excerpt. It therefore refused
 * to shrink, the ellipsis never engaged, and a long quoted message widened the
 * reply card past the message column -- the same failure already fixed on
 * `.reply-author` with `min-width: 0`.
 *
 * Scalar CSS/source-text assertions only; no happy-dom DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
);
const renderer = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url)),
    'utf8',
);

/** Declaration body of an exact selector rule (comments stripped). */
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

test('reply card really nests the preview in a capped flex button (non-vacuity)', () => {
    assert.match(renderer, /class="message-reply-ref"/, 'renderer emits the reply reference button');
    assert.match(renderer, /class="reply-preview"/, 'renderer emits the quoted preview span');
    assert.match(renderer, /class="reply-preview reply-not-loaded"/, 'renderer emits the unloaded fallback span');
    const ref = blockFor('.message-reply-ref');
    assert.match(ref, /display:\s*flex\b/, 'the preview is a flex child');
    assert.match(ref, /max-width:\s*100%\s*;/, 'the card is capped to the message column');
});

test('reply preview can shrink below its min-content width so the ellipsis engages', () => {
    const preview = blockFor('.reply-preview');
    assert.match(preview, /min-width:\s*0\b/, 'flex child must be allowed to shrink below min-content');
    assert.match(preview, /white-space:\s*nowrap\b/, 'excerpt stays on one line');
    assert.match(preview, /overflow:\s*hidden\b/, 'excerpt clips to its own box');
    assert.match(preview, /text-overflow:\s*ellipsis\b/, 'clipped excerpt ends in an ellipsis');
});

test('reply card indent, icon and author truncation are unchanged', () => {
    const ref = blockFor('.message-reply-ref');
    assert.match(ref, /gap:\s*8px\b/, 'icon/author/preview spacing preserved');
    assert.match(ref, /border-inline-start:\s*2px solid var\(--accent\)\s*;/, 'quote indent bar preserved on the leading edge');
    assert.match(ref, /padding:\s*var\(--space-3xs\) var\(--space-2\)\s*;/, 'quote padding preserved');
    assert.match(blockFor('.reply-icon'), /flex-shrink:\s*0\b/, 'icon keeps its fixed size');
    assert.match(blockFor('.reply-author'), /min-width:\s*0\b/, 'author shrink allowance preserved');
    assert.match(blockFor('.reply-author'), /text-overflow:\s*ellipsis\b/, 'author truncation preserved');
});

test('unloaded fallback keeps its actionable treatment', () => {
    const notLoaded = blockFor('.reply-preview.reply-not-loaded');
    assert.match(notLoaded, /color:\s*var\(--accent\)\s*;/, 'fallback stays accent ink');
    assert.match(notLoaded, /font-style:\s*normal\s*;/, 'fallback stays non-italic');
});

test('reply preview introduces no hard-coded colours', () => {
    const preview = blockFor('.reply-preview');
    assert.doesNotMatch(
        preview,
        /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/,
        'colour stays on theme tokens',
    );
});
