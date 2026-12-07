/**
 * Windows High Contrast / `forced-colors: active` active server-rail tile
 * with a loaded server icon.
 *
 * The active tile is drawn with `background-color: Highlight` in the
 * forced-colors block, deliberately keeping an inline `background-image` (a
 * server icon) intact. But that icon is opaque and `background-size: cover`
 * fills the 48px tile, so it covers the Highlight fill: on a server that has
 * an icon, the selected tile still looked identical to every other tile.
 * sidebar.css now also draws a CanvasText edge on the active tile, which is
 * painted on top of the background image and survives forced-colors.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Slice the brace-balanced block whose opening `{` is at `open`. */
function balancedFrom(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block');
}

/** Declaration body of the first rule whose prelude starts at `needle`. */
function ruleAfter(source, needle) {
    const at = source.indexOf(needle);
    assert.notEqual(at, -1, `${needle} not found`);
    const open = source.indexOf('{', at);
    assert.notEqual(open, -1, `no block after ${needle}`);
    return balancedFrom(source, open);
}

/** Body of the `@media (forced-colors: active)` block covering `selector`. */
function forcedColorsBlockFor(source, selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    for (;;) {
        const start = source.indexOf(marker, from);
        if (start === -1) break;
        const body = balancedFrom(source, source.indexOf('{', start));
        if (body.includes(selector)) return body;
        from = start + marker.length;
    }
    throw new Error(`no forced-colors block covers ${selector}`);
}

test('an icon fills the tile, so a fill-only selection cue can be covered', () => {
    const tile = ruleAfter(plain, '.server-item {');
    assert.match(tile, /background-size:\s*cover\s*;/,
        'the server icon background is scaled to fill the whole tile');
    assert.match(tile, /background-position:\s*center\s*;/,
        'and is centred over the tile');
});

test('normal-theme active tile has no edge of its own', () => {
    const active = ruleAfter(plain, '.server-item.active {');
    assert.doesNotMatch(active, /(^|[^-])border(-[a-z]+)?\s*:/,
        'the base active rule relies on fill + shadow, with no border');
});

test('forced-colors keeps the icon image and adds an edge on top of it', () => {
    const block = forcedColorsBlockFor(plain, '.server-item.active');

    assert.match(block, /background-color:\s*Highlight\s*;/,
        'the fill is set with background-color so the icon image survives');
    assert.doesNotMatch(block, /(^|\n)\s*background\s*:/,
        'the background shorthand would reset the icon image');

    assert.match(block, /border:\s*2px solid CanvasText\s*;/,
        'a CanvasText edge is painted over the opaque icon and survives forced-colors');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('the edge rule comes after the base tile rules', () => {
    const mediaAt = plain.indexOf('@media (forced-colors: active)');
    assert.equal(mediaAt > plain.indexOf('.server-item.active {'), true,
        'the forced-colors block follows the base active rule');
});
