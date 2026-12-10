/**
 * Windows High Contrast / `forced-colors: active` switch-thumb regression.
 *
 * `.toggle-slider::after` is the visible thumb of the native checkbox switch.
 * It is drawn only by `background: white` - an author colour that forced-colors
 * replaces with the system Canvas colour, the same colour the slider track
 * becomes. The thumb therefore vanished and the switch had no visible position
 * indicator. inputs.css now redraws the thumb with the CanvasText system colour
 * inside a forced-colors block; the normal-theme white fill is untouched.
 *
 * Stylesheet-text, scalar/boolean assertions only - no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in inputs.css`);
    const open = at + marker.length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

/** Every `@media (forced-colors: active)` block with its source offset. */
function forcedColorsBlocks(source) {
    const needle = '@media (forced-colors: active)';
    const blocks = [];
    let from = 0;
    while (true) {
        const start = source.indexOf(needle, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'forced-colors block has no opening brace');
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors block');
        blocks.push({ start, body: source.slice(open + 1, end) });
        from = end + 1;
    }
    return blocks;
}

const thumb = ruleFor(css, '.toggle-slider::after');
// inputs.css holds several forced-colors blocks (server status dot, switch
// thumb, ...); pick the one that actually governs the thumb rather than the
// first block in the file.
const thumbBlock = forcedColorsBlocks(css).find(({ body }) =>
    /\.toggle-slider::after\s*\{/.test(body));
const thumbOverride = thumbBlock?.body;

test('normal-theme thumb depends on an author white background only', () => {
    assert.equal(/background:\s*white\s*;/.test(thumb), true,
        'the base thumb is painted solely by the author white fill');
    assert.equal(/(?:^|\s)border(?:-color)?\s*:/.test(thumb), false,
        'there is no real border on the thumb to survive forced-colors');
});

test('forced-colors redraws the switch thumb with a system colour', () => {
    assert.ok(thumbOverride, 'expected a forced-colors rule for .toggle-slider::after');
    assert.equal(/background:\s*CanvasText\s*;/.test(thumbOverride), true,
        'CanvasText contrasts with Canvas once author backgrounds collapse');
    assert.equal(thumbOverride.includes('var(--'), false,
        'author tokens are collapsed in forced-colors and cannot be relied on');
});

test('the forced-colors override leaves the base theme untouched', () => {
    const baseAt = css.indexOf('.toggle-slider::after {');
    assert.ok(thumbBlock, 'expected a forced-colors rule for .toggle-slider::after');
    assert.equal(thumbBlock.start > baseAt, true,
        'the forced-colors block must come after the base thumb rule');
    assert.equal(/background:\s*white\s*;/.test(thumb), true,
        'the base white fill must stay intact for normal themes');
});
