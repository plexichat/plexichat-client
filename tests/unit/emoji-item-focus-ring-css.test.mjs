/**
 * Keyboard focus ring for the emoji-grid tiles.
 *
 * In ui/pickers.js each `.emoji-item` is a focusable custom control
 * (role="button", roving tabindex) whose pointer affordance is the `:hover`
 * background + inset ring and `cursor: pointer`. emoji-picker.css had no
 * component-level `:focus-visible` rule, so the token-backed layered ring used
 * by the other button-like controls was absent.
 *
 * The fix restores that ring with `box-shadow: var(--focus-ring)` (layout
 * neutral) plus `outline: none` at component specificity; the global
 * forced-colors `:focus-visible` rule (!important, CanvasText) still wins once
 * box-shadows are stripped. The stylesheet is read as text only - scalar /
 * boolean assertions, no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/emoji-picker.css');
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

test('the emoji tile has a pointer affordance (hover cue + cursor)', () => {
    const base = ruleFor(css, '.emoji-item');
    assert.equal(/cursor:\s*pointer\s*;/.test(base), true);
    const hover = ruleFor(css, '.emoji-item:hover');
    assert.equal(/background\s*:/.test(hover), true);
    assert.equal(/box-shadow\s*:/.test(hover), true);
});

test('the emoji tile restores the token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.emoji-item:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true);
    assert.equal(/box-shadow:\s*var\(--focus-ring\)\s*;/.test(focus), true,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(/outline(?!-offset):(?!\s*none)/.test(focus), false,
        'no new outline colour declaration in the focus rule');
});

test('the --focus-ring token is documented and is a box-shadow', () => {
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\), 0 0 0 4px var\(--ring\)/);
});

test('forced-colors still supplies the CanvasText outline', () => {
    assert.match(reset, /@media \(forced-colors: active\)/);
    assert.match(
        reset,
        /:focus-visible\s*\{[^}]*outline:\s*2px solid CanvasText\s*!important/,
        'global forced-colors outline wins once author shadows are stripped',
    );
});
