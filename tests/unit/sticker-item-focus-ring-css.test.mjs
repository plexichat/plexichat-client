/**
 * UI-153: keyboard focus ring for the sticker-grid tiles.
 *
 * In src/js/ui/pickers.js each `.sticker-item` is a focusable custom control
 * (role="button", roving tabindex) whose pointer affordance is the `:hover`
 * background tint, the `title` tooltip and an inline `cursor: pointer`.
 * The committed src/css/components/emoji-picker.css had no component-level
 * `:focus-visible` rule at all (unlike its `.emoji-tab` / `.emoji-item`
 * siblings, which are already accepted artifacts). The fix adds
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

const css = read('../../src/css/components/emoji-picker.css');
const js = read('../../src/js/ui/pickers.js');
const reset = read('../../src/css/base/reset.css');
const vars = read('../../src/css/base/variables.css');

test('sticker tiles are focusable role=button controls with a roving tabindex', () => {
    assert.equal(js.includes('class="sticker-item" role="button"'), true,
        'sticker tiles expose role=button');
    assert.equal(/tabindex="\$\{idx === 0 \? '0' : '-1'\}"/.test(js), true,
        'only the first sticker tile is a document Tab stop');
    assert.equal(js.includes('title="${escapeAttribute(s.name)}"'), true,
        'pointer users get the native tooltip affordance');
    assert.equal(js.includes('cursor: pointer;'), true,
        'pointer users get the cursor affordance');
});

test('sticker tiles keep their pointer hover cue', () => {
    const hover = ruleFor(css, '.sticker-item:hover');
    assert.equal(/background\s*:/.test(hover), true);
});

test('sticker tiles gain a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.sticker-item:focus-visible');
    assert.equal(/outline:\s*none\s*;/.test(focus), true,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(/box-shadow:\s*var\(--focus-ring\)\s*;/.test(focus), true,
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
