/**
 * Narrow-viewport guard for the emoji / sticker picker popover.
 *
 * `.emoji-picker` is a fixed popover with `width: 320px` and `overflow: hidden`.
 * js/ui/pickers.js positions it with a hard-coded `pickerWidth = 320` and then
 * clamps its `left` offset with `Math.max(10, left)`. At the 320px CSS width
 * produced by 400% zoom that guarantees `left >= 10`, so the popover's right
 * edge lands at >= 330px: the last emoji column / sticker tile sits off-screen
 * and is clipped (WCAG 1.4.10 reflow).
 *
 * The fix caps the popover to the viewport minus the 10px gutters the JS uses
 * on both sides, while keeping 320px as the preferred width on wider screens:
 *   max-width: calc(100vw - 20px);
 *
 * Reads the stylesheet directly — scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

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

test('the picker keeps its fixed 320px preferred width', () => {
    assert.match(blockFor('.emoji-picker'), /width:\s*320px\s*;/);
});

test('the picker is capped to the viewport minus the 10px JS gutters', () => {
    assert.match(
        blockFor('.emoji-picker'),
        /max-width:\s*calc\(100vw\s*-\s*20px\)/,
        'expected a viewport-relative max-width on .emoji-picker',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.emoji-picker');
    assert.doesNotMatch(block, /max-width:\s*320px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
