/**
 * Windows High Contrast / `forced-colors: active` skeleton loading state.
 *
 * `.skeleton` (utilities/animations.css) is the shimmer fill shared by every
 * loading placeholder: the pcx skeleton bars and avatars, the channel /
 * member / message boot skeletons and the suite picker tiles. It is painted
 * only by a background gradient whose stops are author tokens. forced-colors
 * drops background images and collapses those stops onto the system Canvas
 * colour, so the placeholder disappeared and a busy list was
 * indistinguishable from an empty one. animations.css now repaints the fill
 * with the GrayText system colour inside a forced-colors block; the normal
 * theme keeps its gradient and shimmer.
 *
 * Stylesheet-text, scalar/boolean assertions only - no DOM, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url),
    'utf8',
);

/** Brace-balanced body of the block that opens at `from` (index of `{`). */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

/** Declaration body for an exact selector prelude (first match). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    return blockBody(source, match.index + match[0].length - 1);
}

/** Every `@media (forced-colors: active)` block with its source offset. */
function forcedColorsBlocks(source) {
    const needle = '@media (forced-colors: active)';
    const blocks = [];
    let from = 0;
    for (;;) {
        const start = source.indexOf(needle, from);
        if (start === -1) break;
        blocks.push({ start, body: blockBody(source, start) });
        from = start + needle.length;
    }
    return blocks;
}

const base = ruleFor(css, '.skeleton');
const skeletonOverride = forcedColorsBlocks(css).find(({ body }) =>
    /\.skeleton\s*\{/.test(body));

test('normal-theme skeleton is an author gradient with no surviving edge', () => {
    assert.match(base, /background:\s*linear-gradient\(/,
        'the placeholder is painted by a gradient');
    assert.match(base, /var\(--bg-hover\)/,
        'the gradient stops are author tokens');
    assert.equal(/\bborder(-(top|right|bottom|left))?\s*:/.test(base), false,
        'the placeholder has no border to survive forced-colors');
    assert.equal(/\boutline\s*:/.test(base), false,
        'the placeholder has no outline to survive forced-colors');
});

test('forced-colors repaints the skeleton fill with a system colour', () => {
    assert.ok(skeletonOverride, 'expected a forced-colors rule for .skeleton');
    assert.match(skeletonOverride.body, /\.skeleton\s*\{[^}]*background:\s*GrayText\s*;/,
        'GrayText keeps the loading placeholder visible against the forced Canvas');
    assert.equal(skeletonOverride.body.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
    assert.doesNotMatch(skeletonOverride.body, /forced-color-adjust\s*:\s*none/,
        'the fix must not opt the placeholder out of forced colors');
});

test('the single .skeleton override covers every skeleton variant', () => {
    // Every shape helper funnels its fill through the bare `.skeleton` class
    // (skeleton-loader.js, ui/skeleton.js, picker-skeleton.js), so one rule on
    // that class must be enough - no per-shape selector can be required.
    assert.ok(skeletonOverride, 'expected a forced-colors rule for .skeleton');
    assert.doesNotMatch(skeletonOverride.body, /\.(pcx-skeleton|skeleton-(?:avatar|line|text|channel|member|message))/,
        'the override targets the shared .skeleton fill, not individual shapes');
});

test('the forced-colors override leaves the base theme untouched', () => {
    assert.ok(skeletonOverride, 'expected a forced-colors rule for .skeleton');
    const baseAt = css.indexOf('.skeleton {');
    assert.ok(baseAt !== -1 && skeletonOverride.start > baseAt,
        'the forced-colors block must come after the base rule so it wins the cascade');
    assert.match(base, /animation:\s*shimmer\b/,
        'the shimmer must stay intact for normal themes');
});
