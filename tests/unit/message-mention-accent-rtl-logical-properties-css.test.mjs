/**
 * Message mention accent bar RTL guard.
 *
 * `.message.has-mention` marks the row containing a ping of the current user
 * with a 3px accent bar. The bar was `border-left`, which is the inline-start
 * edge only while the writing direction is LTR: under `dir=rtl` the message
 * text starts at the right, so a physical left border sits on the wrong side
 * of the row (the inline-end edge) instead of the leading edge.
 *
 * `border-inline-start` resolves to the identical left border in LTR and
 * follows the writing direction when it flips, so this is a no-op for the
 * current LTR-only UI and correct once a direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/components/mentions.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(css, selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('has-mention accent bar anchors to the inline-start edge', () => {
    const block = blockFor(source, '.message.has-mention');
    assert.match(
        block,
        /border-inline-start:\s*3px solid var\(--accent\)\s*;/,
        '.message.has-mention must use border-inline-start so the accent bar ' +
        'stays on the leading edge when dir=rtl flips it',
    );
    assert.doesNotMatch(
        block,
        /(?:^|[;\s])border-left\s*:/,
        'no physical left border may remain on the direction-bearing edge',
    );
});

test('has-mention wash and accent token are preserved', () => {
    const block = blockFor(source, '.message.has-mention');
    assert.match(block, /background:\s*rgb\(var\(--accent-rgb\),\s*0\.08\)\s*;/);
    assert.match(block, /var\(--accent\)/, 'bar keeps the theme accent token');
});
