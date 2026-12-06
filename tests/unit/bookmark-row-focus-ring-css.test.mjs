/**
 * UI-142: bookmark rows are focusable custom controls (role="button",
 * tabindex="0" in features/bookmarks.js) with a `:hover` accent-border cue
 * and `cursor: pointer`, but bookmarks.css had no component-level
 * `:focus-visible` rule. Scalar CSS/JS-text assertions only - no happy-dom
 * and no DOM-node deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Declaration block of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

const css = read('../../src/css/features/bookmarks.css');
const js = read('../../src/js/features/bookmarks.js');
const reset = read('../../src/css/base/reset.css');

test('bookmark rows are keyboard-focusable custom controls with a pointer cue', () => {
    assert.match(js, /class="feature-list-item"[^>]*role="button"\s+tabindex="0"/,
        'bookmark rows are role="button" / tabindex="0" divs');
    assert.match(ruleFor(css, '#bookmarks-list .feature-list-item'), /cursor:\s*pointer\s*;/,
        'pointer affordance is unchanged');
    assert.match(ruleFor(css, '#bookmarks-list .feature-list-item:hover'),
        /border-color:\s*var\(--accent\)\s*;/,
        'hover accent-border cue is still present');
});

test('bookmark rows gain a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '#bookmarks-list .feature-list-item:focus-visible');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('forced-colors CanvasText outline still survives', () => {
    const fcAt = reset.indexOf('@media (forced-colors: active)');
    assert.notEqual(fcAt, -1, 'reset.css forced-colors block missing');
    const focusAt = reset.indexOf(':focus-visible', fcAt);
    const close = reset.indexOf('}', focusAt);
    assert.match(reset.slice(focusAt, close), /outline:\s*2px solid CanvasText\s*!important\s*;/,
        'global forced-colors outline beats the component box-shadow');
});

test('bookmarks.css loads after reset.css so the scoped rule can override', () => {
    const entry = read('../../src/css/entry-main.css');
    assert.equal(entry.indexOf('./features/bookmarks.css') > entry.indexOf('./base/reset.css'), true);
});
