/**
 * Message content RTL guard.
 *
 * The rendered message body is read in the writing direction: markdown lists
 * indent from the leading edge and the accent bars on replies, blockquotes,
 * embeds and forwarded previews sit on the leading edge of their card. Those
 * edges were physical (`padding-left` on lists, `border-left` on the accent
 * bars), which is the leading edge only while the direction is LTR: under
 * `dir=rtl` the text starts at the right while the indent and the bar stay on
 * the left, so list markers collide with the text and the accent reads as a
 * trailing decoration.
 *
 * Logical properties (`padding-inline-start`, `border-inline-start`) resolve
 * to the identical declarations in LTR and follow the writing direction when
 * it flips, so this is a no-op for the current LTR-only UI and correct once a
 * direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector prelude. */
function blockFor(css, selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('markdown lists indent from the inline-start edge', () => {
    const block = blockFor(source, '.message-text ul, .message-text ol');
    assert.match(
        block,
        /padding-inline-start:\s*22px\s*;/,
        'list markers must indent from the leading edge so they do not ' +
        'collide with the text when dir=rtl flips it',
    );
    assert.doesNotMatch(
        block,
        /(?:^|[;\s])padding-left\s*:/,
        'no physical left padding may remain on the direction-bearing edge',
    );
});

test('reply reference accent bar anchors to the inline-start edge', () => {
    const block = blockFor(source, '.message-reply-ref');
    assert.match(block, /border-inline-start:\s*2px solid var\(--accent\)\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-left\s*:/);
});

test('blockquote accent bar anchors to the inline-start edge', () => {
    const block = blockFor(source, '.message-text blockquote');
    assert.match(block, /border-inline-start:\s*3px solid var\(--accent\)\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-left\s*:/);
});

test('embed accent bar anchors to the inline-start edge', () => {
    const block = blockFor(source, '.message-embed');
    assert.match(block, /border-inline-start:\s*4px solid var\(--accent\)\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-left\s*:/);
});

test('forwarded preview accent bar anchors to the inline-start edge', () => {
    const block = blockFor(source, '.feature-forward-msg');
    assert.match(block, /border-inline-start:\s*3px solid var\(--accent\)\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\s])border-left\s*:/);
});

test('non-vacuity: markdown list markers are still restored', () => {
    assert.match(source, /\.message-text ul \{ list-style: disc; \}/);
    assert.match(source, /\.message-text ol \{ list-style: decimal; \}/);
});
