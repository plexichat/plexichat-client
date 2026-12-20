/**
 * Windows High Contrast / `forced-colors: active` switch on/off regression.
 *
 * The settings switch is painted entirely by author colours: a white thumb on
 * a `--bg-tertiary` track when off, and the same thumb on the `--accent` track
 * when on. forced-colors replaces every one of those fills with the system
 * Canvas colour, and the checked rule sets `border-color: transparent`, so the
 * on state kept no edge either. Both states rendered as an empty track with a
 * dot, distinguished only by the dot's 18px offset. inputs.css now redraws the
 * on state with the Highlight / HighlightText system pair (plus a CanvasText
 * edge) and keeps the off thumb CanvasText; the normal-theme white thumb and
 * accent track are untouched.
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

const checkedTrack = ruleFor(css, '.toggle input:checked + .toggle-slider');
const checkedThumb = ruleFor(css, '.toggle input:checked + .toggle-slider::after');

// inputs.css holds several forced-colors blocks (server status dot, switch,
// range slider); pick the one that governs the switch thumb.
const switchBlock = forcedColorsBlocks(css).find(({ body }) =>
    /\.toggle-slider::after\s*\{/.test(body));
const switchOverride = switchBlock?.body;

test('normal-theme switch state depends on author fills only', () => {
    assert.match(checkedTrack, /background:\s*var\(--accent\)\s*;/,
        'the on state is painted by the author accent fill');
    assert.match(checkedTrack, /border-color:\s*transparent\s*;/,
        'the on state has no edge of its own to survive forced-colors');
    assert.match(checkedThumb, /transform:\s*translateX\(18px\)\s*;/,
        'the thumb offset is the only on/off positional cue');
});

test('forced-colors redraws the on state with a system colour pair', () => {
    assert.ok(switchOverride, 'expected a forced-colors rule for the switch');
    assert.match(switchOverride, /\.toggle input:checked \+ \.toggle-slider\s*\{[^}]*background:\s*Highlight\s*;/,
        'the on track must use the Highlight system fill');
    assert.match(switchOverride, /\.toggle input:checked \+ \.toggle-slider\s*\{[^}]*border-color:\s*CanvasText\s*;/,
        'the on track must keep a visible edge instead of transparent');
    assert.match(switchOverride, /\.toggle input:checked \+ \.toggle-slider::after\s*\{[^}]*background:\s*HighlightText\s*;/,
        'the on thumb must use HighlightText so it reads on the Highlight fill');
    assert.match(switchOverride, /\.toggle-slider::after\s*\{\s*background:\s*CanvasText\s*;/,
        'the off thumb stays CanvasText on Canvas');
});

test('the forced-colors override relies on system colours, not author tokens', () => {
    assert.ok(switchOverride, 'expected a forced-colors rule for the switch');
    assert.equal(switchOverride.includes('var(--'), false,
        'author tokens are collapsed in forced-colors and cannot be relied on');
    assert.doesNotMatch(switchOverride, /transparent/,
        'a transparent edge disappears in forced-colors');
});

test('the forced-colors override leaves the base theme untouched', () => {
    assert.ok(switchBlock, 'expected a forced-colors rule for the switch');
    const baseAt = css.indexOf('.toggle input:checked + .toggle-slider {');
    assert.ok(baseAt !== -1 && switchBlock.start > baseAt,
        'the forced-colors block must come after the base checked rule');
    assert.match(checkedTrack, /background:\s*var\(--accent\)\s*;/,
        'the accent on-fill must stay intact for normal themes');
});
