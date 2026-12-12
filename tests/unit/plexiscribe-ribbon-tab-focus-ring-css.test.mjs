// Regression: PlexiScribe ribbon tabs are focusable custom controls
// (role="tab" + roving tabindex set in plexiscribe/toolbar/actions.js) with a
// `:hover` pointer cue. Their `:focus-visible` ring was the outward
// `--focus-ring` token (reaching 4px out), but `.plexiscribe-ribbon-tabs`
// is an `overflow-x: auto` scrollport with 0 vertical padding and a 0
// gap, so the tabs sit flush with its clipped top/bottom edges and
// flush against each neighbour: every arm of the outward ring was
// clipped or painted over. The fix draws the same 2px --ring marker
// inset inside the tab (the emoji-tab treatment for the same geometry).
// Scalar CSS-contract check only: read stylesheets as text and assert
// declarations; no happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS_URL = new URL('../../src/css/features/plexiscribe.css', import.meta.url);
const css = readFileSync(CSS_URL, 'utf8');
const vars = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const reset = readFileSync(new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');
const emojiPicker = read('../../src/css/components/emoji-picker.css');
const plexisum = read('../../src/css/suite/plexisum.css');
const modalUi = read('../../src/js/plexiscribe/modal-ui.js');
const actions = read('../../src/js/plexiscribe/toolbar/actions.js');

/** Declaration body of an exact selector, comments stripped. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(^|\\})' + '\\s*' + escaped + '\\s*\\{([\\s\\S]*?)\\}', 'm').exec(plain);
    assert.ok(match, "expected a " + selector + " { ... } rule in plexiscribe.css");
    return match[2];
}

test('ribbon tabs are real buttons in the strip with a roving tabindex', () => {
    assert.equal(modalUi.includes('<button class="plexiscribe-ribbon-tab'), true,
        'tabs are built as native buttons');
    assert.equal(modalUi.includes('<div class="plexiscribe-ribbon-tabs">'), true,
        'the strip wraps the tab buttons');
    assert.equal(actions.includes('t.setAttribute("role", "tab")'), true,
        'wireRibbonActions gives each tab role=tab');
    assert.equal(actions.includes('t.setAttribute("tabindex", active ? "0" : "-1")'), true,
        'the active tab is the single keyboard stop');
});

test('premise: the outward ring reach never fit the 0-gap, 0-vertical-padding strip', () => {
    const token = vars.match(/--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 ([0-9.]+)px var\(--ring\)/);
    assert.ok(token, 'outward --focus-ring token anatomy');
    const reach = Number(token[1]);
    assert.equal(reach, 4);
    const strip = ruleBody(css, '.plexiscribe-ribbon-tabs');
    const gap = Number(strip.match(/gap:\s*([0-9.]+)(?:px)?;/)[1]);
    assert.equal(gap, 0);
    assert.ok(gap < reach, 'the neighbour begins flush and paints over the side arm');
    const vPad = Number(strip.match(/padding:\s*([0-9.]+)(?:px)?\s+/)[1]);
    assert.equal(vPad, 0);
    assert.ok(vPad < reach, 'top/bottom arms run past the 0 padding into the clipped edge');
    assert.equal(/overflow-x:\s*auto\s*;/.test(strip), true,
        'the strip is a scrollport that clips arms reaching past its edges');
});

test('premise: no ribbon-tab state carries a box-shadow to clobber', () => {
    assert.equal(/box-shadow/.test(ruleBody(css, '.plexiscribe-ribbon-tab')), false,
        'base tab is background/border/ink only');
    assert.equal(/box-shadow/.test(ruleBody(css, '.plexiscribe-ribbon-tab:hover')), false,
        'hover is background/ink only');
    assert.equal(/box-shadow/.test(ruleBody(css, '.plexiscribe-ribbon-tab.active')), false,
        'the active cue is ink/border/weight only, so an inset focus shadow clobbers nothing');
});

test('ribbon tabs gain a layout-neutral inset focus-visible ring', () => {
    const focus = ruleBody(css, '.plexiscribe-ribbon-tab:focus-visible');
    assert.match(focus, /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'keyboard focus draws the 2px --ring marker inset, inside the tab');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'the outward --focus-ring token is clipped in the flush tab strip');
    assert.match(focus, /outline:\s*none\s*;/,
        'component outline suppressed so only the inset ring shows in normal themes');
    assert.equal(/(padding|margin|width|height|border|display|position|font-size)\s*:/.test(focus), false,
        'focus rule must not reflow the tab');
});

test('audit: neighbouring clipped strips already draw their ring inset', () => {
    assert.match(ruleBody(emojiPicker, '.emoji-tab:focus-visible'),
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'emoji category tabs already use the inset treatment - unchanged');
    assert.match(ruleBody(css, '.ribbon-group-content .ribbon-btn:focus-visible'),
        /box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/,
        'ribbon tool buttons in groups already use the inset treatment - unchanged');
    // NB: a grouped hover/focus rule for this selector appears first, so
    // match the standalone inset rule directly instead of ruleBody's
    // first hit.
    const plexisumPlain = plexisum.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.match(plexisumPlain,
        /\.plexisum-col-header:focus-visible\s*\{\s*outline:\s*none;\s*box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\);\s*\}/,
        'PlexiSum column headers already use the inset treatment - unchanged');
});

test('pointer cue and the shared ring token are intact', () => {
    assert.match(ruleBody(css, '.plexiscribe-ribbon-tab'), /cursor:\s*pointer\s*;/,
        'tab keeps its pointer affordance');
    assert.match(ruleBody(css, '.plexiscribe-ribbon-tab:hover'), /background:/,
        'hover cue is unchanged');
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/,
        'the documented token is a layered, theme-aware ring');
});

test('focus rule preserves the forced-colors outline', () => {
    const focus = ruleBody(css, '.plexiscribe-ribbon-tab:focus-visible');
    assert.equal(/outline[^;]*!important/.test(focus), false,
        'component rule must not override forced-colors with !important');
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline still wins');
});
