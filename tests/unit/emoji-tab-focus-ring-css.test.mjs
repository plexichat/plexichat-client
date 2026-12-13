/**
 * Keyboard focus ring for the emoji/sticker picker category tabs.
 *
 * In ui/pickers.js every `.emoji-tab` is a focusable custom control
 * (role="tab", roving tabindex) whose pointer affordance is the `:hover`
 * background/colour tint and `cursor: pointer`. emoji-picker.css had no
 * component-level `:focus-visible` rule of its own, so the token-backed
 * layered ring used by the other button-like controls was absent here.
 *
 * The fix draws the ring as a layout-neutral INSET box-shadow with
 * `outline: none` at component specificity: the shared `--focus-ring`
 * token is an outward ring reaching 4px out, which the 3px-padded,
 * overflow-x: auto tab strip clips and whose side arms the neighbouring
 * tabs (2px gap) paint over. The same 2px `--ring` marker inset keeps the
 * indicator inside the tab. The global forced-colors `:focus-visible`
 * rule (!important, CanvasText) still wins once box-shadows are stripped.
 * Stylesheet is read as text only - scalar / boolean assertions, no
 * happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/emoji-picker.css');
const reset = read('../../src/css/base/reset.css');
const vars = read('../../src/css/base/variables.css');
const js = read('../../src/js/ui/pickers.js');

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

test('category tabs are role=tab controls with a pointer affordance', () => {
    const base = ruleFor(css, '.emoji-tab');
    assert.equal(/cursor:\s*pointer\s*;/.test(base), true);
    assert.equal(/background\s*:/.test(ruleFor(css, '.emoji-tab:hover')), true);
    assert.equal(js.includes('role="tab"'), true, 'markup declares role=tab');
    assert.equal(js.includes('tabindex='), true, 'markup declares a roving tabindex');
});

test('the tab restores a layout-neutral inset focus ring', () => {
    const focus = ruleFor(css, '.emoji-tab:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true);
    assert.equal(/box-shadow:\s*inset 0 0 0 2px var\(--ring, var\(--accent\)\)\s*;/.test(focus), true,
        'keyboard focus draws the 2px --ring marker inset, inside the tab');
    assert.equal(focus.includes('var(--focus-ring)'), false,
        'the outward --focus-ring token is clipped by the strip and covered by neighbours');
    assert.equal(/outline(?!-offset):(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/width\s*:|height\s*:|padding\s*:/.test(focus), false,
        'the focus rule must not change the 32px tab geometry');
});

test('the --focus-ring token is documented and is a box-shadow', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors keeps both the CanvasText outline and the active-tab edge', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(
        reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped',
    );
    assert.match(
        css,
        /@media \(forced-colors: active\)[\s\S]*?\.emoji-tab\.active[\s\S]*?border-bottom:\s*2px solid CanvasText\s*;/,
        'existing forced-colors selected-tab cue is preserved',
    );
});
