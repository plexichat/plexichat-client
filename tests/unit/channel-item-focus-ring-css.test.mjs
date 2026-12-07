/**
 * UI-151: channel rows are focusable custom controls (role="button",
 * tabindex="0" in modules/servers/channels.js) with a `:hover` background cue
 * and `cursor: pointer`, but sidebar.css had no component-level
 * `:focus-visible` rule. Scalar CSS/JS-text assertions only - no happy-dom
 * and no DOM-node deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Declaration block of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(css, selector) {
    // Line-anchor the selector so `.channel-item {` cannot match the
    // substring inside `.channel-sidebar.compact .channel-item {`.
    const idx = css.indexOf(`\n${selector} {`);
    const at = idx === -1 ? -1 : idx + 1;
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

const css = read('../../src/css/layout/sidebar.css');
const js = read('../../src/js/modules/servers/channels.js');
const reset = read('../../src/css/base/reset.css');

test('channel rows are keyboard-focusable custom controls with a pointer cue', () => {
    assert.match(js, /item\.className = 'channel-item';/,
        'channel rows use the channel-item class');
    assert.match(js, /item\.setAttribute\('role', 'button'\);/,
        'channel rows expose button semantics');
    assert.match(js, /item\.tabIndex = channelItemTabIndex\(/,
        'channel rows derive a keyboard tab stop from the active flag');
    assert.match(ruleFor(css, '.channel-item'), /cursor:\s*pointer\s*;/,
        'pointer affordance is unchanged');
    assert.match(ruleFor(css, '.channel-item:hover'),
        /background:\s*var\(--surface-hover\)\s*;/,
        'hover background cue is still present');
});

test('channel rows gain a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.channel-item:focus-visible');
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

test('sidebar.css loads after reset.css so the scoped rule can override', () => {
    const entry = read('../../src/css/entry-main.css');
    assert.equal(entry.indexOf('./layout/sidebar.css') > entry.indexOf('./base/reset.css'), true);
});
