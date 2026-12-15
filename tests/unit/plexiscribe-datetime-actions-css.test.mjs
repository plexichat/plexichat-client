/**
 * PlexiScribe date & time popover actions layout guard.
 *
 * toolbar/popovers.js openDateTimePopover() appended its four format
 * .ribbon-btn buttons directly into the .plexiscribe-headerfooter-popover
 * container one after another, with no whitespace text nodes between
 * them. That container had no CSS rule anywhere and .ribbon-btn carries
 * no margin, so the inline-flex buttons rendered flush-touching --
 * unlike the sibling .find-replace-actions row in the same sheet, which
 * is a wrapping flex row with an 8px gap. The buttons now sit in a
 * .plexiscribe-datetime-actions wrapper row laid out the same way. The
 * header/footer dialog sharing the popover container is unaffected: its
 * buttons already sit in the .plexiscribe-mailmerge-actions flex row.
 *
 * Scalar CSS/markup assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscribe.css').replace(/\/[\s\S]*?\*\//g, '');
const js = read('../../src/js/plexiscribe/toolbar/popovers.js');

/** All declaration blocks for an exact standalone selector (comments stripped). */
function blocksFor(selector) {
    const marker = `${selector} {`;
    const blocks = [];
    let from = 0;
    let start;
    while ((start = css.indexOf(marker, from)) !== -1) {
        const open = css.indexOf('{', start);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        from = close + 1;
    }
    assert.ok(blocks.length > 0, `missing CSS rule: ${selector}`);
    return blocks;
}

test('date-time popover still emits the four format buttons in a wrapper row', () => {
    const fnAt = js.indexOf('export function openDateTimePopover(anchor)');
    assert.notEqual(fnAt, -1, 'openDateTimePopover still exists');
    const segment = js.slice(fnAt);
    assert.match(
        segment,
        /actions\.className = "plexiscribe-datetime-actions";/,
        'the date-time buttons sit in a datetime-actions wrapper',
    );
    assert.match(
        segment,
        /container\.appendChild\(actions\);/,
        'the wrapper row is appended into the popover container',
    );
    assert.match(
        segment,
        /actions\.appendChild\(btn\);/,
        'the format buttons are appended into the wrapper row',
    );
    assert.match(
        segment,
        /btn\.className = "ribbon-btn";/,
        'the appended format buttons are still .ribbon-btn buttons',
    );
});

test('datetime-actions row is a wrapping flex row with an 8px gap', () => {
    const blocks = blocksFor('.plexiscribe-datetime-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b)),
        'the datetime-actions row must lay its buttons out as a flex row',
    );
    assert.ok(
        blocks.some((b) => /\bgap:\s*8px\s*;/.test(b)),
        'the datetime-actions gap must match the sibling .find-replace-actions 8px gap',
    );
    assert.ok(
        blocks.some((b) => /\bflex-wrap:\s*wrap\b/.test(b)),
        'the datetime-actions row must wrap so the buttons never push past the popover edge',
    );
});

test('sibling find-replace actions row keeps the same flex gap', () => {
    const blocks = blocksFor('.find-replace-actions');
    assert.ok(
        blocks.some((b) => /\bdisplay:\s*flex\b/.test(b) && /\bgap:\s*8px\s*;/.test(b)),
        '.find-replace-actions must stay a flex row with an 8px gap',
    );
});
