/**
 * Windows High Contrast / `forced-colors: active` range-slider regression.
 *
 * `input[type="range"]` is `appearance: none` and the track and both thumbs
 * are painted only by author backgrounds (`--bg-tertiary`, `--accent`,
 * `--text-muted` when disabled). forced-colors replaces every author
 * background with the system Canvas colour, so the 16px thumb disappeared
 * into the 6px track and the slider had no visible value or affordance cue.
 * inputs.css now redraws the track edge and thumbs with system colours inside
 * a forced-colors block; the normal-theme chrome is untouched.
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

const track = ruleFor(css, 'input[type="range"]');
const webkitThumb = ruleFor(css, 'input[type="range"]::-webkit-slider-thumb');
const mozThumb = ruleFor(css, 'input[type="range"]::-moz-range-thumb');

// inputs.css holds several forced-colors blocks (server status dot, switch
// thumb, range slider); pick the one that governs the range thumb.
const rangeBlock = forcedColorsBlocks(css).find(({ body }) =>
    /input\[type="range"\]::-webkit-slider-thumb\s*[,{]/.test(body));
const rangeOverride = rangeBlock?.body;

test('normal-theme range chrome depends on author backgrounds only', () => {
    assert.equal(/background:\s*var\(--bg-tertiary\)\s*;/.test(track), true,
        'the track is painted solely by an author surface token');
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(webkitThumb), true,
        'the webkit thumb is painted solely by the author accent');
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(mozThumb), true,
        'the firefox thumb is painted solely by the author accent');
    for (const [name, body] of [['track', track], ['webkit thumb', webkitThumb], ['firefox thumb', mozThumb]]) {
        const border = /(?:^|\n)\s*border(?:-color)?\s*:\s*([^;]+);/.exec(body);
        assert.equal(border === null || border[1].trim() === 'none', true,
            `${name} has no real border to survive forced-colors`);
    }
});

test('forced-colors redraws the range track edge and thumbs with system colours', () => {
    assert.ok(rangeOverride, 'expected a forced-colors rule for the range thumb');
    const trackOverride = rangeOverride.slice(
        rangeOverride.indexOf('input[type="range"] {'),
        rangeOverride.indexOf('input[type="range"]::-webkit-slider-thumb'),
    );
    assert.match(trackOverride, /border:\s*1px solid CanvasText\s*;/,
        'the track keeps a visible CanvasText groove edge');
    assert.equal(/background:\s*CanvasText\s*;/.test(rangeOverride), true,
        'CanvasText contrasts with Canvas once author backgrounds collapse');
    assert.equal(rangeOverride.includes('var(--'), false,
        'author tokens are collapsed in forced-colors and cannot be relied on');
});

test('the disabled thumb stays distinct in forced-colors', () => {
    assert.ok(rangeOverride, 'expected a forced-colors rule for the range thumb');
    const disabled = rangeOverride.slice(
        rangeOverride.indexOf('input[type="range"]:disabled::-webkit-slider-thumb'),
    );
    assert.match(disabled, /background:\s*GrayText\s*;/,
        'GrayText is the system colour for disabled controls');
});

test('the forced-colors override leaves the base theme untouched', () => {
    const baseAt = css.indexOf('input[type="range"]::-webkit-slider-thumb {');
    assert.ok(rangeBlock, 'expected a forced-colors rule for the range thumb');
    assert.equal(rangeBlock.start > baseAt, true,
        'the forced-colors block must come after the base thumb rule');
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(webkitThumb), true,
        'the base accent thumb must stay intact for normal themes');
    assert.equal(/forced-color-adjust\s*:\s*none/.test(css), false,
        'forced-color-adjust: none would suppress the system colours we rely on');
});
