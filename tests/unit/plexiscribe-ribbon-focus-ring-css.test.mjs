/**
 * Keyboard focus ring for the PlexiScribe ribbon tool buttons.
 *
 * The ribbon buttons (`.ribbon-btn`, built as real <button>s by
 * toolbar/dom.js + toolbar/tabs.js and grouped into
 * `.ribbon-group-content` containers) had no component-level
 * `:focus-visible` rule, so keyboard focus fell back to the global
 * reset outline: 2px wide at a 2px offset, reaching 4px beyond the
 * button. The groups pack the buttons at a 2px gap (1px at <=768px)
 * with only 4px of vertical group padding, so that ring cannot be
 * drawn whole: the next button begins 2px away and paints over the
 * focused button's entire right arm (the outline band spans 2-4px
 * out, exactly where the sibling starts), and the top/bottom arms
 * just touch the group edge. The fix draws the same 2px --ring marker
 * as an inset shadow inside the button (the message hover-toolbar /
 * emoji-tab treatment for the same clipped geometry), scoped to
 * `.ribbon-group-content` so ribbon-btns in dialogs/popovers keep
 * the outward ring; the global forced-colors `:focus-visible` rule
 * (!important, CanvasText) still wins once box-shadows are stripped.
 * `.ribbon-btn.active` carries no box-shadow (background/border/ink
 * only), so the inset focus ring does not clobber the active cue.
 *
 * Audit note (pinned below): the neighbouring whiteboard tool buttons
 * already draw their ring inset (`outline-offset: -2px`), and the
 * PlexiSum format bar packs its buttons at the 4px `--space-xs` token
 * (band ends exactly at the neighbour edge), so neither changes.
 * Stylesheet/text only - scalar / boolean assertions, no happy-dom,
 * no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const scribe = strip(read('../../src/css/features/plexiscribe.css'));
const reset = strip(read('../../src/css/base/reset.css'));
const whiteboard = strip(read('../../src/css/features/whiteboard.css'));
const dom = read('../../src/js/plexiscribe/toolbar/dom.js');
const tabs = read('../../src/js/plexiscribe/toolbar/tabs.js');

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    let prev = start - 1;
    while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
    assert.notEqual(source[prev], ',', `${selector} must be an exact selector, not a group member`);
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

/** Reach (px) of the global reset focus outline: width + offset. */
function globalReach() {
    const m = reset.match(
        /:focus-visible\s*\{\s*outline:\s*([0-9.]+)px solid var\(--ring\);\s*outline-offset:\s*([0-9.]+)px;/,
    );
    assert.ok(m, 'global reset :focus-visible outline anatomy');
    return Number(m[1]) + Number(m[2]);
}

test('ribbon tool buttons are .ribbon-btn controls inside .ribbon-group-content', () => {
    assert.equal(dom.includes('className: "ribbon-group-content"'), true,
        'toolbar groups wrap their controls in .ribbon-group-content');
    assert.equal(
        dom.includes('className: "ribbon-btn ribbon-btn-icon"') ||
            tabs.includes('createElement("button", { className: "ribbon-btn"'),
        true,
        'group children are built as .ribbon-btn buttons');
});

test('premise: the global outline reach never fit the 2px-gap ribbon groups', () => {
    const reach = globalReach();
    assert.equal(reach, 4);
    const content = ruleFor(scribe, '.ribbon-group-content');
    const gap = Number(content.match(/gap:\s*([0-9.]+)px;/)[1]);
    assert.equal(gap, 2);
    assert.ok(gap < reach, 'the next button covers the focused right outline arm');
    const group = ruleFor(scribe, '.ribbon-group');
    const pad = Number(group.match(/padding:\s*([0-9.]+)px /)[1]);
    assert.equal(pad, 4);
    assert.ok(pad <= reach, 'top/bottom arms only just touch the group edge');
});

test('premise: ribbon buttons had no component focus rule of their own', () => {
    assert.equal(/(^|\n)\.ribbon-btn:focus-visible \{/.test(scribe), false,
        'unscoped .ribbon-btn:focus-visible is absent - ribbon focus used the global outline');
    assert.equal(/box-shadow/.test(ruleFor(scribe, '.ribbon-btn.active')), false,
        'the active cue is background/border/ink only, so an inset focus shadow clobbers nothing');
});

test('the ribbon group button draws a layout-neutral inset focus ring', () => {
    const focus = ruleFor(scribe, '.ribbon-group-content .ribbon-btn:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/.test(focus), true,
        'keyboard focus draws the 2px --ring marker inset, inside the button');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'the outward --focus-ring token is covered between 2px-gap buttons');
    assert.equal(/(^|[^-])(width|height|padding|margin)\s*:/.test(focus), false,
        'the focus rule must not change button or group geometry');
});

test('audit: whiteboard tool buttons already draw their ring inset', () => {
    const wb = ruleFor(whiteboard, '.whiteboard-tool-btn:focus-visible');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(wb), true,
        'whiteboard toolbar already uses the inset-ring treatment - unchanged');
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});
