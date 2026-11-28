/**
 * Keyboard focus ring for the artifacts type-filter segmented tabs.
 *
 * In src/js/artifacts.js each `.artifact-type-btn` is a focusable custom
 * control (role="tab", roving tabindex, arrow-key navigation) whose pointer
 * affordance is `cursor: pointer` plus the `:hover` background/ink shift.
 * src/css/features/artifacts.css had no component-level `:focus-visible`
 * rule at all, so the token-backed layered ring used by the other
 * button-like controls was absent. The fix restores it with
 * `box-shadow: var(--focus-ring)` (layout neutral) plus `outline: none` at
 * component specificity; the global forced-colors `:focus-visible` rule
 * (!important, CanvasText) still wins once box-shadows are stripped.
 *
 * Stylesheets are read as text only - scalar/string assertions, no happy-dom
 * and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/artifacts.css');
const js = read('../../src/js/artifacts.js');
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

test('type-filter tabs have a pointer affordance (hover cue + cursor)', () => {
    const base = ruleFor(css, '.artifact-type-btn');
    assert.equal(/cursor:\s*pointer\s*;/.test(base), true);
    const hover = ruleFor(css, '.artifact-type-btn:hover');
    assert.equal(/background\s*:/.test(hover), true);
    assert.equal(/color\s*:/.test(hover), true);
});

test('the tabs are focusable role=tab controls with roving tabindex', () => {
    assert.equal(js.includes('all.setAttribute("role", "tab");'), true);
    assert.equal(js.includes('all.setAttribute("tabindex", "0");'), true);
    assert.equal(js.includes('btn.setAttribute("role", "tab");'), true);
    assert.equal(js.includes('btn.setAttribute("tabindex", "-1");'), true);
});

test('the tabs restore the token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.artifact-type-btn:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true);
    assert.equal(/box-shadow:\s*var\(--focus-ring\)\s*;/.test(focus), true,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(/outline(?!-offset):(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
});

test('the --focus-ring token is the documented double box-shadow ring', () => {
    assert.match(
        vars,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/,
    );
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(
        reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped',
    );
});
