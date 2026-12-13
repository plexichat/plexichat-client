/**
 * Keyboard focus ring for the PlexiSum column-header filter buttons.
 *
 * The column-header buttons (`.plexisum-col-header`, built as real
 * <button>s by workspace/grid.js and packed into the
 * `.plexisum-column-headers` strip by workspace/surface.js) had a
 * grouped `:focus-visible` rule setting only background/ink, so the
 * visible ring came from the global reset outline: 2px wide at a
 * 2px offset, reaching 4px beyond the button. The strip packs the
 * buttons at a 2px gap with only 3px of vertical padding inside an
 * `overflow-x: auto` scrollport, so that ring cannot be drawn
 * whole: the next button begins 2px away and paints over a focused
 * button's entire right arm (the outline band spans 2-4px out,
 * exactly where the sibling starts), and the top/bottom arms run
 * past the 3px padding into the scrollport's clipped edge. The fix
 * draws the same 2px --ring marker as an inset shadow inside the
 * button (the ribbon / message hover-toolbar treatment for the
 * same clipped geometry), plus `outline: none` at component
 * specificity; the global forced-colors `:focus-visible` rule
 * (!important, CanvasText) still wins once box-shadows are
 * stripped. No col-header state carries a box-shadow (hover is
 * background/ink, `.is-filtered` is background/border/ink), so the
 * inset ring clobbers nothing, and the grouped hover/focus
 * background/ink rule is untouched.
 *
 * Audit note (pinned below): the neighbouring PlexiSum toolbars were
 * checked and fit the 4px reach - the format bar packs at the
 * `--space-xs` token (4px, band ends exactly at the neighbour edge)
 * with 4px vertical padding, and the ribbon row packs at a 4px
 * gap - so they are unchanged. Stylesheet/text only - scalar /
 * boolean assertions, no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workspaceGridSource } from './helpers/workspace-grid-source.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const plexisum = strip(read('../../src/css/suite/plexisum.css'));
const reset = strip(read('../../src/css/base/reset.css'));
const variables = strip(read('../../src/css/base/variables.css'));
const grid = workspaceGridSource();
const surface = read('../../src/js/suite/apps/plexisum/workspace/surface.js');

/** Declaration body of a standalone (non-grouped) `selector { ... }`. */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    let from = 0;
    for (;;) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
        let prev = start - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] !== ',') {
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
        from = start + marker.length;
    }
}

/** Reach (px) of the global reset focus outline: width + offset. */
function globalReach() {
    const m = reset.match(
        /:focus-visible\s*\{\s*outline:\s*([0-9.]+)px solid var\(--ring\);\s*outline-offset:\s*([0-9.]+)px;/,
    );
    assert.ok(m, 'global reset :focus-visible outline anatomy');
    return Number(m[1]) + Number(m[2]);
}

test('column-header buttons are real buttons inside .plexisum-column-headers', () => {
    assert.equal(grid.includes("document.createElement('button')"), true,
        'column headers are built as native buttons');
    assert.equal(grid.includes("btn.className = 'plexisum-col-header'"), true,
        'the buttons carry .plexisum-col-header');
    assert.equal(surface.includes("columnHeaders.className = 'plexisum-column-headers'"), true,
        'the strip wraps the buttons in .plexisum-column-headers');
});

test('premise: the global outline reach never fit the 2px-gap, 3px-padded strip', () => {
    const reach = globalReach();
    assert.equal(reach, 4);
    const stripRule = ruleFor(plexisum, '.plexisum-column-headers');
    const gap = Number(stripRule.match(/gap:\s*([0-9.]+)px;/)[1]);
    assert.equal(gap, 2);
    assert.ok(gap < reach, 'the next button covers the focused right outline arm');
    const vPad = Number(stripRule.match(/padding:\s*([0-9.]+)px\s+[0-9.]+px;/)[1]);
    assert.equal(vPad, 3);
    assert.ok(vPad < reach, 'top/bottom arms run past the padding into the clipped edge');
    assert.equal(/overflow-x:\s*auto\s*;/.test(stripRule), true,
        'the strip is a scrollport that clips arms reaching past its padding');
});

test('premise: no col-header state carries a box-shadow to clobber', () => {
    assert.equal(/box-shadow/.test(ruleFor(plexisum, '.plexisum-col-header')), false,
        'base button is background/border/ink only');
    assert.equal(/box-shadow/.test(ruleFor(plexisum, '.plexisum-col-header.is-filtered')), false,
        'the filtered cue is background/border/ink only, so an inset focus shadow clobbers nothing');
});

test('the column-header button draws a layout-neutral inset focus ring', () => {
    const focus = ruleFor(plexisum, '.plexisum-col-header:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/.test(focus), true,
        'keyboard focus draws the 2px --ring marker inset, inside the button');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'the outward --focus-ring token is covered between 2px-gap buttons');
    assert.equal(/(^|[^-])(width|height|padding|margin)\s*:/.test(focus), false,
        'the focus rule must not change button or strip geometry');
});

test('premise: the grouped hover/focus background+ink rule is untouched', () => {
    assert.equal(
        /\.plexisum-col-header:hover,\s*\.plexisum-col-header:focus-visible\s*\{\s*background:\s*var\(--bg-hover\);\s*color:\s*var\(--text-primary\);\s*\}/.test(plexisum),
        true,
        'hover/focus-visible still share the background/ink treatment');
});

test('audit: the neighbouring PlexiSum toolbars fit the outward ring', () => {
    const reach = globalReach();
    const space1 = Number(variables.match(/--space-1:\s*([0-9.]+)px;/)[1]);
    assert.equal(/--space-xs:\s*var\(--space-1\);/.test(variables), true,
        '--space-xs resolves to the --space-1 token');
    const formatBar = ruleFor(plexisum, '.plexisum-format-bar');
    assert.equal(/gap:\s*var\(--space-xs\);/.test(formatBar), true,
        'format bar packs at the --space-xs token');
    assert.equal(space1, reach,
        'format-bar gap equals the reach - the outline band ends exactly at the neighbour edge');
    assert.equal(/padding:\s*var\(--space-xs\)\s+var\(--space-sm\);/.test(formatBar), true,
        'format-bar vertical padding is also the 4px token, so arms fit inside it');
    const ribbonRow = ruleFor(plexisum, '.plexisum-ribbon-row');
    const ribbonGap = Number(ribbonRow.match(/gap:\s*([0-9.]+)px;/)[1]);
    assert.equal(ribbonGap, reach,
        'ribbon-row gap equals the reach - not covered and unchanged');
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});
