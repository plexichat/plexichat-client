// Regression: the PlexiStash view/collection items
// (.plexistash-view-item, real <button>s built per scope and per
// collection in stash-home.js renderStashDashboard, packed into
// .plexistash-views / .plexistash-collections; collections also carry
// .plexistash-collection) had no :focus-visible rule, so their
// keyboard ring came from the global outward outline in
// base/reset.css (2px at a 2px offset, reaching 4px out). The groups
// pack their items at a 2px gap (column, and row-wrap in the narrow
// layout) and one item per group is always the active
// scope/collection with a --surface-selected fill; that active
// sibling begins 2px out, inside the focused item's outline band
// (2-4px out), and paints over the focused item's bottom (or, in
// row-wrap, right) arm when it is DOM-later. This is the sidebar
// sibling of the .plexistash-view-toggle fix (e0beb08a) and the
// launcher .plexisuite-view-toggle fix (f8369e06): the same 2px
// --ring marker is drawn as an inset shadow inside the button (the
// cell-picker / emoji-tab treatment for the same packed geometry).
// Scalar CSS-contract check only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css');
const reset = read('../../src/css/base/reset.css');
const stashHome = read('../../src/js/suite/apps/plexistash/stash-home.js');
const workspace = read('../../src/js/suite/apps/plexistash/workspace.js');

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

test('the stash views/collections pack real buttons at a 2px gap, one always active', () => {
    assert.equal(stashHome.includes("className = 'plexistash-views'"), true,
        'the scope group uses .plexistash-views');
    assert.equal(stashHome.includes("className = 'plexistash-collections'"), true,
        'the collection group uses .plexistash-collections');
    assert.equal(stashHome.includes("button.className = 'plexistash-view-item';"), true,
        'each scope item carries .plexistash-view-item');
    assert.equal(stashHome.includes("className = 'plexistash-view-item plexistash-collection'"), true,
        'each collection item carries both .plexistash-view-item and .plexistash-collection');
    assert.equal(stashHome.includes("document.createElement('button')"), true,
        'view/collection items are real <button>s');
    assert.match(stashHome, /aria-pressed/,
        'view/collection items are pressed-state toggles');
    const reach = globalReach();
    assert.equal(reach, 4, 'global keyboard ring reaches 4px out');
    const group = ruleBody(css, '.plexistash-views,\n.plexistash-collections');
    const gap = Number(group.match(/gap:\s*([0-9.]+)px\s*;/)[1]);
    assert.equal(gap, 2, 'the view/collection groups pack their items 2px apart');
    assert.ok(gap < reach,
        'the neighbour begins inside the focused item outline band');
    const btn = ruleBody(css, '.plexistash-view-item');
    assert.match(btn, /background:\s*transparent\s*;/,
        'inactive items are transparent at rest');
    assert.match(btn, /border:\s*0\s*;/,
        'items carry no border at rest');
    assert.equal(/box-shadow/.test(btn), false,
        'the resting item carries no box-shadow for the focus ring to clobber');
    const active = ruleBody(css, '.plexistash-view-item.is-active');
    assert.match(active, /background:\s*var\(--surface-selected\)\s*;/,
        'the active item carries the --surface-selected fill in every such state');
    assert.equal(/box-shadow/.test(active), false,
        'the active item carries no box-shadow for the focus ring to clobber');
});

test('stash view/collection items gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.plexistash-view-item:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the item');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the item');
});

test('the inset ring is scoped to view items, not the workspace collection select', () => {
    assert.match(workspace, /<select class="form-input plexistash-collection"/,
        'the workspace collection control is a form-input <select> sharing the collection class');
    assert.equal(/\.plexistash-collection:focus/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), false,
        'no :focus rule targets the bare collection class, so the select keeps its form-input ring');
});
