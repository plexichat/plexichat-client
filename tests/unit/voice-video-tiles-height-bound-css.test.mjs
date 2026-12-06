/**
 * Short-viewport overflow guard for the voice video participant tiles.
 *
 * `.voice-video-container` is `position: fixed; bottom: 80px; right: 20px`
 * with wrapping flex rows, and every `.voice-video` tile is a fixed 135px
 * tall. The container had no height bound of its own, so the stack grew
 * upward past the top of the viewport and the earliest tiles became
 * unreachable (no scroll): measured in Chromium at a 320x480 viewport, three
 * camera tiles made the container 425px tall and the first tile started at
 * -25px; five tiles at 768x400 started at -105px. Narrow widths make it worse
 * because the tiles wrap one per row.
 *
 * The fix caps the container at the viewport height minus the bottom anchor
 * and a 20px top gutter, and lets the stack scroll. Fullscreen keeps filling
 * the viewport by resetting the cap. Scalar CSS-text assertions only -- no
 * DOM construction or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
);

/** Every style rule as { selectors: string[], body: string } (comments stripped). */
function rules() {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = [];
    for (const match of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = match[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        out.push({ selectors, body: match[2] });
    }
    return out;
}

/** Declaration body of the single rule whose selector list contains `selector`. */
function ruleFor(selector) {
    const found = rules().filter((rule) => rule.selectors.includes(selector));
    assert.equal(found.length, 1, `expected exactly one rule for \`${selector}\``);
    return found[0].body;
}

test('the tile stack stays a wrapped, bottom-right anchored overlay', () => {
    const container = ruleFor('.voice-video-container');
    assert.match(container, /position:\s*fixed;/, 'the overlay is viewport-anchored');
    assert.match(container, /bottom:\s*80px;/, 'the bottom anchor is the 80px this bound reserves');
    assert.match(container, /right:\s*20px;/, 'the right anchor is unchanged');
    assert.match(container, /flex-wrap:\s*wrap;/, 'tiles still wrap instead of overflowing horizontally');
    assert.match(container, /max-width:\s*400px;/, 'the desktop width cap is unchanged');
});

test('the container is bounded to the viewport above its bottom anchor', () => {
    const container = ruleFor('.voice-video-container');
    const bound = container.match(/max-height:\s*calc\(\s*100dvh\s*-\s*(\d+)px\s*\)\s*;/);
    assert.ok(bound, 'the tile stack must cap its height against the dynamic viewport');
    const bottom = Number(container.match(/bottom:\s*(\d+)px;/)[1]);
    const reserved = Number(bound[1]);
    assert.equal(
        reserved - bottom,
        20,
        'the cap keeps a 20px top gutter above the 80px bottom anchor',
    );
    assert.match(
        container,
        /overflow-y:\s*auto;/,
        'tiles past the cap must be scrollable instead of unreachable',
    );
});

test('fullscreen still fills the viewport', () => {
    for (const selector of ['.voice-video-container:fullscreen', '.voice-video-container.fullscreen']) {
        const fullscreen = ruleFor(selector);
        assert.match(fullscreen, /max-height:\s*none;/, `${selector} must drop the stack cap`);
        assert.match(fullscreen, /max-width:\s*none;/, `${selector} keeps its existing width reset`);
        assert.match(fullscreen, /inset:\s*0;/, `${selector} still covers the viewport`);
    }
});

test('the guard is non-vacuous: fixed 135px tiles exceed the cap at small sizes', () => {
    const tile = ruleFor('.voice-video');
    const height = Number(tile.match(/height:\s*(\d+)px;/)[1]);
    assert.equal(height, 135, 'tile height is the fixed row height the cap has to absorb');
    // Three stacked rows plus two 10px gaps: 425px, which no longer fits the
    // 380px cap available on a 480px-tall viewport.
    const threeRows = 3 * height + 2 * 10;
    assert.equal(threeRows > 480 - 100, true, 'three tiles overflow a 480px viewport without the cap');
});
