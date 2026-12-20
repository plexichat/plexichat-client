/**
 * Scroll-to-bottom pill RTL guard.
 *
 * `.scroll-to-bottom-btn` is an in-flow sticky pill inside the message pane.
 * It is placed at the inline end by an auto margin, but those margins were
 * physical (`margin-left: auto; margin-right: ...`): under `dir=rtl` the auto
 * margin still absorbs the free space on the left, pinning the pill to the
 * physical right (the inline-start edge in RTL) instead of following the
 * writing direction. `margin-inline: auto var(--space-md)` resolves to the
 * identical declarations in LTR and mirrors once a direction is set.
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

test('scroll-to-bottom pill anchors with logical margins', () => {
    const block = blockFor(source, '.scroll-to-bottom-btn');
    assert.match(
        block,
        /margin-inline:\s*auto\s+var\(--space-md\)\s*;/,
        'auto inline-start margin places the pill at the inline end, token gutter on the inline end',
    );
    assert.doesNotMatch(
        block,
        /(?:^|[;\s])margin-(?:left|right)\s*:/,
        'no physical side margins may remain on the direction-bearing edges',
    );
});

test('scroll-to-bottom pill keeps its sticky pane anchoring', () => {
    const block = blockFor(source, '.scroll-to-bottom-btn');
    assert.match(block, /position:\s*sticky\s*;/, 'still anchored to the scrollport');
    assert.match(block, /bottom:\s*var\(--space-md\)\s*;/, 'token gap above the composer');
    assert.match(block, /width:\s*max-content\s*;/, 'still shrink-wraps');
});
