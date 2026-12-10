/**
 * The emoji/sticker category-tab focus ring must be inset, not outward.
 *
 * `.emoji-tab:focus-visible` drew the shared `--focus-ring` token:
 * `0 0 0 2px var(--bg-primary), 0 0 0 4px var(--ring)` - an OUTWARD ring
 * reaching 4px beyond the tab on every side. The tabs live in
 * `.emoji-picker-tabs`, a scrollport (`overflow-x: auto`, which also makes
 * the vertical axis a clipping scroll container) padded by only 3px, so
 * the outer 1px of the ring was clipped at the strip edges. Worse, the
 * 2px gap between tabs means a neighbouring tab's background paints over
 * the ring's side arms: within the 2px gap only the --bg-primary layer
 * showed, so the ring-coloured part was invisible on both sides of every
 * interior tab - exactly the tabs a keyboard user arrows through. WCAG
 * 2.4.7 focus-visible was effectively unmet for this roving-tabindex
 * tablist in the picker header.
 *
 * Like `.pcx-palette-input:focus-visible` (a ring inside a clipped panel),
 * the tab now draws the same 2px `--ring` marker as an inset shadow: it
 * stays inside the 32px tab, cannot be clipped by the strip or covered by
 * a neighbour, and changes no geometry - the category-rail fit (24px tab
 * floor, 2px gap, 3px strip padding) is untouched.
 *
 * Stylesheet/token text only - scalar assertions, no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/emoji-picker.css');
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

function pxIn(block, property) {
    const match = block.match(new RegExp(`(?:^|[^-])${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

const strip = ruleFor(css, '.emoji-picker-tabs');
const stripPad = pxIn(strip, 'padding');
const stripGap = pxIn(strip, 'gap');
const focusToken = vars.match(
    /--focus-ring:\s*0 0 0 ([0-9.]+)px var\(--bg-primary\), 0 0 0 ([0-9.]+)px var\(--ring\)/,
);
assert.ok(focusToken, '--focus-ring token anatomy');
const ringInner = Number(focusToken[1]);
const ringOuter = Number(focusToken[2]);

test('premise: the outward ring never fit the strip it lives in', () => {
    assert.match(strip, /overflow-x:\s*auto\s*;/, 'the strip is a clipping scrollport');
    assert.equal(stripPad, 3);
    assert.equal(stripGap, 2);
    assert.equal(ringInner, 2);
    assert.equal(ringOuter, 4);
    assert.ok(stripPad < ringOuter, 'strip padding clips the ring outer layer');
    assert.ok(stripGap < ringOuter, 'neighbours cover the ring side arms past the gap');
    assert.ok(stripGap <= ringInner, 'only the --bg-primary layer showed between tabs');
});

test('the tab focus ring is drawn inset, inside the tab itself', () => {
    const focus = ruleFor(css, '.emoji-tab:focus-visible');
    assert.match(
        focus,
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
    );
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'no outward token ring remains for the strip to clip');
    assert.equal(/(^|[^-])(width|height|padding)\s*:/.test(focus), false,
        'the focus rule must not change the 32px tab geometry');
});

test('rail geometry is unchanged by the inset ring', () => {
    const tab = ruleFor(css, '.emoji-tab');
    assert.equal(pxIn(tab, 'min-width'), 24);
    assert.equal(pxIn(tab, 'height'), 32);
});

test('the focused selected tab composes bar first, then the inset ring', () => {
    assert.match(
        ruleFor(css, '.emoji-tab.active:focus-visible'),
        /box-shadow:\s*inset 0 -2px 0 currentcolor,\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'selection bar stays painted over the ring bottom arm',
    );
});
