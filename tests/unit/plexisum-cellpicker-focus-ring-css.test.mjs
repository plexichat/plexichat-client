// Regression: the PlexiSum cell-picker cells (.plexisum-cellpicker-cell,
// real <button>s built per-cell in panels.js and packed into
// .plexisum-cellpicker-grid) had only a grouped hover/focus rule that
// recolours the border and ink, so their keyboard ring came from the
// global outward outline in base/reset.css (2px at a 2px offset,
// reaching 4px out). The grid packs the cells at a 2px gap and every
// cell state is opaque (a --bg-secondary fill with a 1px border; the
// selected cell is an opaque --accent fill), so the neighbour
// beginning 2px out sits inside the focused cell's outline band
// (2-4px out) and paints over its right and bottom arms. The fix
// draws the same 2px --ring marker as an inset shadow inside the
// cell (the column-header / composer-tools treatment for the same
// packed geometry), leaving the grouped hover/focus border/ink rule
// untouched. Scalar CSS-contract check only: read sources as text
// and assert declarations; no happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexisum.css');
const reset = read('../../src/css/base/reset.css');
const variables = read('../../src/css/base/variables.css');
const panels = read('../../src/js/suite/apps/plexisum/workspace/panels.js');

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

/** First numeric px gap of an exact selector rule. */
function ruleGap(source, selector) {
    const m = ruleBody(source, selector).match(/gap:\s*([0-9.]+)px\s*;/);
    assert.ok(m, 'expected a px gap in ' + selector);
    return Number(m[1]);
}

test('the cellpicker packs real opaque cell buttons at a 2px gap', () => {
    assert.equal(panels.includes("grid.className = 'plexisum-cellpicker-grid'"), true,
        'the picker grid uses .plexisum-cellpicker-grid');
    assert.equal(panels.includes("cell.className = 'plexisum-cellpicker-cell'"), true,
        'each cell carries .plexisum-cellpicker-cell');
    assert.equal(panels.includes("document.createElement('button')"), true,
        'cells are real <button>s');
    assert.equal(panels.includes('for (let c = 0; c < columns'), true,
        'several cells are built per row into the packed grid');
    const reach = globalReach();
    assert.equal(reach, 4, 'global keyboard ring reaches 4px out');
    const gap = ruleGap(css, '.plexisum-cellpicker-grid');
    assert.equal(gap, 2, 'the cellpicker packs its cells 2px apart');
    assert.ok(gap < reach,
        'the neighbour begins inside the focused cell outline band');
    const cell = ruleBody(css, '.plexisum-cellpicker-cell');
    assert.match(cell, /background:\s*var\(--bg-secondary\)\s*;/,
        'cells are opaque, so a trailing neighbour paints over the outward ring arms');
    assert.match(cell, /border:\s*1px solid var\(--border\)\s*;/,
        'cells carry a 1px border in their resting state');
    assert.match(ruleBody(css, '.plexisum-cellpicker-cell.is-selected'),
        /background:\s*var\(--accent\)\s*;/,
        'the selected cell is an opaque accent fill too');
});

test('premise: the dialog body padding clears the reach at the grid edges', () => {
    const reach = globalReach();
    const body = ruleBody(css, '.plexisum-dialog-body');
    assert.equal(/overflow-y:\s*auto\s*;/.test(body), true,
        'the dialog body is the scrollport holding the grid');
    assert.match(body, /padding:\s*var\(--space-md\)\s*;/,
        'the grid sits inside the dialog body padding');
    const md = variables.match(/--space-md:\s*var\(--space-4\)\s*;/);
    assert.ok(md, '--space-md aliases --space-4');
    const space4 = variables.match(/--space-4:\s*([0-9.]+)px\s*;/);
    assert.ok(space4, '--space-4 anatomy');
    assert.ok(Number(space4[1]) >= reach,
        'the 16px body padding clears the 4px reach at the grid edges');
});

test('premise: no cell state carries a box-shadow to clobber', () => {
    for (const sel of ['.plexisum-cellpicker-cell', '.plexisum-cellpicker-cell.is-selected']) {
        assert.equal(/box-shadow/.test(ruleBody(css, sel)), false,
            sel + ' is fill/border/ink only, so an inset focus shadow clobbers nothing');
    }
    const grouped = css.replace(/\/\*[\s\S]*?\*\//g, '')
        .match(/\.plexisum-cellpicker-cell:hover,\s*\.plexisum-cellpicker-cell:focus-visible\s*\{([\s\S]*?)\}/);
    assert.ok(grouped, 'the grouped hover/focus rule exists');
    assert.equal(/box-shadow/.test(grouped[1]), false,
        'hover/focus is border/ink only');
    assert.equal(/outline/.test(grouped[1]), false,
        'the grouped rule never suppressed the global outward outline');
});

test('cellpicker cells gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.plexisum-cellpicker-cell:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the cell');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'no outward --focus-ring token is used in the packed grid');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the cell');
});
