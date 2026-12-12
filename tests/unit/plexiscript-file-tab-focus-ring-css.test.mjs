// Regression: PlexiScript file tabs are focusable custom controls
// (div role="tab" + roving tabindex in plexiscript/project-files.js).
// They had no component-level :focus-visible rule, so keyboard focus
// drew the global outward outline from base/reset.css (2px at a 2px
// offset, reaching 4px out). But .plexiscript-file-tabs is an
// overflow-x:auto scrollport with a 2px gap and 0 bottom padding: the
// bottom arm is clipped whole at the strip's bottom edge and each
// side arm is painted over by the neighbouring tab, leaving only the
// top arm visible. The fix draws the same 2px --ring marker inset
// inside the tab (the PlexiScribe ribbon-tab treatment for the same
// clipped geometry), preserving the box-shadow cues that the .active
// and .drop-target states already carry. Scalar CSS-contract check
// only: read stylesheets as text and assert declarations; no
// happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/plexiscript.css');
const reset = read('../../src/css/base/reset.css');
const js = read('../../src/js/plexiscript/project-files.js');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})' + '\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, 'expected a ' + selector + ' { ... } rule');
    return match[2];
}

test('file tabs are focusable role=tab divs with a roving tabindex', () => {
    assert.equal(js.includes('tab.setAttribute("role", "tab");'), true,
        'each file tab gets role=tab');
    assert.equal(js.includes('tab.tabIndex = active ? 0 : -1;'), true,
        'only the active tab is the keyboard stop');
    assert.equal(js.includes('close.className = "plexiscript-file-tab-close";'), true,
        'the strip also holds the native close buttons');
});

test('premise: the global outward reach never fit the 2-gap, 0-bottom-padding strip', () => {
    const global = ruleBody(reset, ':focus-visible');
    const width = Number(global.match(/outline:\s*([0-9.]+)px\s+solid/)[1]);
    const offset = Number(global.match(/outline-offset:\s*([0-9.]+)px\s*;/)[1]);
    const reach = width + offset;
    assert.equal(reach, 4, 'global keyboard ring reaches 4px out');
    const strip = ruleBody(css, '.plexiscript-file-tabs');
    assert.equal(/overflow-x:\s*auto\s*;/.test(strip), true,
        'the strip is a scrollport that clips arms reaching past its edges');
    const gap = Number(strip.match(/gap:\s*([0-9.]+)px\s*;/)[1]);
    assert.equal(gap, 2);
    assert.ok(gap < reach, 'the neighbour begins 2px out and paints over the side arm');
    const pad = strip.match(/padding:\s*([0-9.]+)px\s+([0-9.]+)px\s+([0-9.]+)\s*;/);
    assert.ok(pad, 'strip padding anatomy');
    assert.equal(Number(pad[1]), 4, 'top padding');
    assert.ok(Number(pad[1]) <= reach, 'only the top arm fits, flush with the clipped edge');
    assert.equal(Number(pad[3]), 0);
    assert.ok(Number(pad[3]) < reach, 'the bottom arm runs past the 0 padding into the clipped edge');
});

test('premise: only the .active and .drop-target tab states carry a box-shadow', () => {
    assert.equal(/box-shadow/.test(ruleBody(css, '.plexiscript-file-tab')), false,
        'base tab is background/border/ink only');
    assert.equal(/box-shadow/.test(ruleBody(css, '.plexiscript-file-tab.dragging')), false,
        'dragging is opacity only');
    assert.equal(/box-shadow/.test(ruleBody(css, '.plexiscript-file-tab.renaming')), false,
        'renaming is border-colour only');
    assert.match(ruleBody(css, '.plexiscript-file-tab.active'),
        /box-shadow:\s*inset 0 2px 0 var\(--accent\)\s*;/,
        'the active cue is an inset top-edge shadow to preserve');
    assert.match(ruleBody(css, '.plexiscript-file-tab.drop-target'),
        /box-shadow:\s*inset 3px 0 0 var\(--accent\)\s*;/,
        'the drop cue is an inset leading-edge shadow to preserve');
});

test('file tabs gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.plexiscript-file-tab:focus-visible');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the tab');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'no outward --focus-ring token is used in the clipped strip');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the tab');
});

test('focused variants restate the shadow cue each state already carries', () => {
    assert.match(ruleBody(css, '.plexiscript-file-tab.active:focus-visible'),
        /box-shadow:\s*inset 0 2px 0 var\(--accent\), inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'active+focused keeps the top-edge cue alongside the inset ring');
    assert.match(ruleBody(css, '.plexiscript-file-tab.drop-target:focus-visible'),
        /box-shadow:\s*inset 3px 0 0 var\(--accent\), inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'drop-target+focused keeps the leading-edge cue alongside the inset ring');
});
