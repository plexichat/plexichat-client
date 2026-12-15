// Regression: the PlexiStash view-mode buttons
// (.plexistash-view-toggle-btn, real <button>s built per mode in
// stash-home.js renderStashViewToggle and packed into
// .plexistash-view-toggle) had no :focus-visible rule, so their
// keyboard ring came from the global outward outline in
// base/reset.css (2px at a 2px offset, reaching 4px out). The toggle
// packs the two buttons at a 1px gap and one button is always the
// active mode with a --surface-selected fill; that active sibling
// begins 1px out, inside the focused button's outline band (2-4px
// out), and paints over its right arm when it is the DOM-second
// button (List active, Grid focused). This is the PlexiStash sibling
// of the launcher .plexisuite-view-toggle-btn fix (f8369e06): the
// same 2px --ring marker is drawn as an inset shadow inside the
// button (the cell-picker / emoji-tab treatment for the same packed
// geometry), preserving the active button's inset bottom-bar cue.
// Scalar CSS-contract check only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css');
const reset = read('../../src/css/base/reset.css');
const stashHome = read('../../src/js/suite/apps/plexistash/stash-home.js');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})' + '\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}').exec(plain);
    assert.ok(match, 'expected a ' + selector + ' { ... } rule');
    return match[2];
}

/** Reach (px) of the global reset focus outline: width + offset. */
function globalReach() {
    const m = reset.replace(/\/\*[\s\S]*?\*\//g, '').match(
        /:focus-visible\s*\{\s*outline:\s*([0-9.]+)px solid var\(--ring\);\s*outline-offset:\s*([0-9.]+)px;/,
    );
    assert.ok(m, 'global reset :focus-visible outline anatomy');
    return Number(m[1]) + Number(m[2]);
}

test('the stash view toggle packs real buttons at a 1px gap, one always active', () => {
    assert.equal(stashHome.includes("className = 'plexistash-view-toggle'"), true,
        'the toggle group uses .plexistash-view-toggle');
    assert.equal(stashHome.includes("className = 'plexistash-view-toggle-btn'"), true,
        'each mode button carries .plexistash-view-toggle-btn');
    assert.equal(stashHome.includes("document.createElement('button')"), true,
        'toggle modes are real <button>s');
    assert.match(stashHome, /STASH_VIEW_MODES = \['grid', 'list'\]/,
        'Grid is built before List, so an active List paints after a focused Grid');
    const reach = globalReach();
    assert.equal(reach, 4, 'global keyboard ring reaches 4px out');
    const group = ruleBody(css, '.plexistash-view-toggle');
    const gap = Number(group.match(/gap:\s*([0-9.]+)px\s*;/)[1]);
    assert.equal(gap, 1, 'the toggle packs its buttons 1px apart');
    assert.ok(gap < reach,
        'the neighbour begins inside the focused button outline band');
    const btn = ruleBody(css, '.plexistash-view-toggle-btn');
    assert.match(btn, /background:\s*transparent\s*;/,
        'inactive buttons are transparent at rest');
    assert.equal(/box-shadow/.test(btn), false,
        'the resting button carries no box-shadow for the focus ring to clobber');
    const active = ruleBody(css, '.plexistash-view-toggle-btn.is-active');
    assert.match(active, /background:\s*var\(--surface-selected\)\s*;/,
        'the active button is filled in every such state');
    assert.match(active, /box-shadow:\s*inset 0 -2px 0 currentcolor\s*;/,
        'the active button marks selection with an inset bottom bar');
});

test('stash view-toggle buttons gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.plexistash-view-toggle-btn:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the button');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the button');
});

test('the active stash button keeps its bottom bar when focused', () => {
    const activeFocus = ruleBody(css, '.plexistash-view-toggle-btn.is-active:focus-visible');
    assert.match(activeFocus,
        /box-shadow:\s*inset 0 -2px 0 currentcolor, inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'active+focused keeps the bottom bar and adds the inset ring');
    assert.equal(/outline/.test(activeFocus), false,
        'the plain focus rule already suppresses the outward outline');
});
