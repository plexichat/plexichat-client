/**
 * UI-147: keyboard focus ring for the friend-modal tabs.
 *
 * In src/js/friends/index.js each `.friend-tab` is a focusable custom control
 * (role="tab" with a roving tabindex / arrow-key navigation) whose pointer
 * affordance is `cursor: pointer` plus a `:hover` ink/background shift. The
 * committed src/css/features/friends.css had no component-level
 * `:focus-visible` rule at all, so the token-backed layered ring used by the
 * other button-like controls was absent. The fix adds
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

const css = read('../../src/css/features/friends.css');
const js = read('../../src/js/friends/index.js');
const reset = read('../../src/css/base/reset.css');
const vars = read('../../src/css/base/variables.css');
const entry = read('../../src/css/entry-main.css');

test('friend tabs are focusable role=tab controls with roving tabindex', () => {
    assert.equal(js.includes("tab.setAttribute('role', 'tab');"), true,
        'friend tabs expose role=tab');
    assert.match(js, /setAttribute\(['"]tabindex['"],\s*active \? ['"]0['"] : ['"]-1['"]\)/,
        'only the active tab is a document Tab stop');
});

test('friend tabs keep their pointer affordance (cursor + hover cue)', () => {
    assert.match(ruleFor(css, '.friend-tab'), /cursor:\s*pointer\s*;/);
    const hover = ruleFor(css, '.friend-tab:hover');
    assert.match(hover, /background\s*:/);
    assert.match(hover, /color\s*:/);
});

test('friend tabs gain a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.friend-tab:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(/outline(?!-offset)\s*:(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('the --focus-ring token is the documented double box-shadow ring', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(reset, /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped');
});

test('friends.css loads after reset.css so the scoped rule can override', () => {
    assert.equal(entry.indexOf('./features/friends.css') > entry.indexOf('./base/reset.css'), true);
});
