/**
 * Fenced code-block bidi direction guard.
 *
 * A code block is read in logical order: the developer typed
 * `let s = "مرحبا (test)";` and expects the statement to start at the left and
 * the trailing `;` to stay at the end. `.md-code-block` only declared
 * overflow/padding, so it inherited the page direction: under `dir=rtl` the
 * paragraph is laid out right-to-left and the Unicode bidi algorithm reorders
 * the whole line -- the semicolon jumps to the far left, the quotes swap
 * sides, and `let s =` reads from the right edge (Chromium-verified visual
 * order `;")test( ابحرم" = let s`). Code is LTR by nature regardless of the
 * surrounding UI language, so the block pins `direction: ltr`; RTL runs
 * inside a line (Arabic identifiers, comments) still render in their own
 * right-to-left order, but the line itself keeps logical order.
 *
 * Scalar/source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_PATH = new URL('../../src/css/features/messages.css', import.meta.url);
const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('fenced code block pins left-to-right direction', () => {
    const block = blockFor('.md-code-block');
    assert.match(
        block,
        /(?:^|[;\s])direction:\s*ltr\s*;/,
        'code must not inherit the surrounding RTL direction -- a bidi-reordered ' +
        'line flips punctuation and reads backwards',
    );
});

test('fenced code block is never flipped back to RTL', () => {
    assert.doesNotMatch(css, /\.md-code-block[^{}]*\{[^}]*direction:\s*rtl/,
        'no rule may re-declare direction:rtl on the code block');
});

test('non-vacuity: the block is still a scrolling <pre> surface', () => {
    const block = blockFor('.md-code-block');
    assert.match(block, /overflow-x:\s*auto\s*;/, 'horizontal scrolling must stay on the block');
    assert.match(blockFor('.md-code-block code'), /white-space:\s*pre\s*;/,
        'the code child must keep white-space:pre');
});
