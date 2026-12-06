/**
 * Notification row keyboard focus ring - scalar CSS-text assertions only.
 *
 * `.notification-item` is a `role="button"`/`tabindex="0"` div rendered by
 * notifications.js. header.css paints a `:hover` fill (a pointer cue) but had
 * no component-level `:focus-visible` rule. The fix draws the documented
 * `--focus-ring` token as a box-shadow - layout-neutral, so the row box and
 * centred avatar geometry do not change - while the global forced-colors
 * `:focus-visible` outline still wins with !important once box-shadows are
 * stripped. No happy-dom and no DOM-node deep-diff.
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

const css = read('../../src/css/layout/header.css');

test('notification row keeps its pointer hover cue', () => {
    assert.match(ruleFor(css, '.notification-item:hover'), /background:\s*var\(--bg-hover\)\s*;/);
    assert.match(ruleFor(css, '.notification-item.unread:hover'), /background:\s*color-mix\(/);
});

test('notification row gets a token-backed, layout-neutral keyboard ring', () => {
    const focus = ruleFor(css, '.notification-item:focus-visible');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'ring uses the documented --focus-ring token');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(/\b(?:border|padding|margin|width|height|display|position)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('forced-colors system-colour outline still survives', () => {
    const reset = read('../../src/css/base/reset.css');
    const fcAt = reset.indexOf('@media (forced-colors: active)');
    assert.notEqual(fcAt, -1, 'reset.css forced-colors block missing');
    const focusAt = reset.indexOf(':focus-visible', fcAt);
    const close = reset.indexOf('}', focusAt);
    assert.match(reset.slice(focusAt, close), /outline:\s*2px solid CanvasText\s*!important\s*;/,
        'global forced-colors outline beats the component box-shadow');
});

test('header.css loads after reset.css so the scoped rule can override', () => {
    const entry = read('../../src/css/entry-main.css');
    assert.equal(entry.indexOf('./layout/header.css') > entry.indexOf('./base/reset.css'), true);
});
