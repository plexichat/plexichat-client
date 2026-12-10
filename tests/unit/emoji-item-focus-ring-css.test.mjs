/**
 * Keyboard focus ring for the emoji-grid tiles.
 *
 * In ui/pickers.js each `.emoji-item` is a focusable custom control
 * (role="button", roving tabindex) whose pointer affordance is the `:hover`
 * background + inset ring and `cursor: pointer`. emoji-picker.css had no
 * component-level `:focus-visible` rule, so the token-backed layered ring used
 * by the other button-like controls was absent.
 *
 * The shared `--focus-ring` token is an OUTWARD ring reaching 4px beyond
 * the tile, but `.emoji-category-grid` packs the 36px tiles at a 2px gap
 * with 2px side padding: neighbouring tiles paint over the ring's side
 * arms past the gap, leaving only the --bg-primary layer between tiles
 * (the same geometry that took the outward ring off `.emoji-tab`). The
 * fix draws the same 2px `--ring` marker as an INSET shadow like the
 * tile's `:hover` ring, plus `outline: none` at component specificity;
 * the global forced-colors `:focus-visible` rule (!important, CanvasText)
 * still wins once box-shadows are stripped. Stylesheet/text only -
 * scalar / boolean assertions, no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/emoji-picker.css');
const reset = read('../../src/css/base/reset.css');
const vars = read('../../src/css/base/variables.css');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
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

test('the emoji tile has a pointer affordance (hover cue + cursor)', () => {
    const base = ruleFor(css, '.emoji-item');
    assert.equal(/cursor:\s*pointer\s*;/.test(base), true);
    const hover = ruleFor(css, '.emoji-item:hover');
    assert.equal(/background\s*:/.test(hover), true);
    assert.equal(/box-shadow\s*:/.test(hover), true);
});

test('premise: the outward ring never fit the 2px-gap tile grid', () => {
    const grid = ruleFor(css, '.emoji-category-grid');
    const gap = Number(grid.match(/gap:\s*([0-9.]+)px/)[1]);
    const sidePad = Number(grid.match(/padding:\s*0\s+([0-9.]+)px/)[1]);
    const token = vars.match(
        /--focus-ring:\s*0 0 0 ([0-9.]+)px var\(--bg-primary\), 0 0 0 ([0-9.]+)px var\(--ring\)/,
    );
    assert.ok(token, '--focus-ring token anatomy');
    assert.equal(gap, 2);
    assert.equal(sidePad, 2);
    assert.ok(gap < Number(token[2]), 'neighbours cover the ring arm past the gap');
    assert.ok(sidePad < Number(token[2]), 'side padding clips the ring outer layer');
});

test('the emoji tile draws a layout-neutral inset focus ring', () => {
    const focus = ruleFor(css, '.emoji-item:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true);
    assert.equal(
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/.test(focus), true,
        'keyboard focus draws the 2px --ring marker inset, inside the tile',
    );
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'the outward --focus-ring token is covered between 2px-gap tiles');
    assert.equal(/outline(?!-offset):(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/(^|[^-])(width|height|padding|margin)\s*:/.test(focus), false,
        'the focus rule must not change the 36px tile geometry');
});

test('the --focus-ring token is documented and is a box-shadow', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(
        reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped',
    );
});
