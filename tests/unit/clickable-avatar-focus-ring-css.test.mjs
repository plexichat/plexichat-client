/**
 * UI-161: the message author avatar is a focusable custom control. The renderer
 * emits `<div class="message-avatar clickable-avatar" ...>` and `messages.js`
 * wires it as role="button" / tabindex="0"; `avatars.css` gives it a pointer
 * cursor and a hover transform/shadow cue, but had no component-level
 * `:focus-visible` rule. Scalar CSS/JS-text assertions only - no happy-dom and
 * no DOM-node deep-diff.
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

const css = read('../../src/css/components/avatars.css');
const renderer = read('../../src/js/modules/messages/message-renderer.js');
const messages = read('../../src/js/messages.js');
const reset = read('../../src/css/base/reset.css');

test('message avatar is a keyboard-focusable custom control with a pointer cue', () => {
    assert.match(renderer, /class="message-avatar clickable-avatar"/,
        'renderer emits the clickable-avatar control');
    assert.match(messages, /wireProfileTrigger\("\.clickable-avatar"\);/,
        'the avatar is wired as a profile trigger');
    const wire = messages.slice(messages.indexOf('const wireProfileTrigger = (selector) => {'),
        messages.indexOf('wireProfileTrigger(".clickable-avatar");'));
    assert.match(wire, /setAttribute\(\s*["']role["']\s*,\s*["']button["']\s*\)/,
        'trigger exposes button semantics');
    assert.match(wire, /setAttribute\(\s*["']tabindex["']\s*,\s*["']0["']\s*\)/,
        'trigger is in the Tab order');
    assert.match(ruleFor(css, '.clickable-avatar'), /cursor:\s*pointer\s*;/,
        'pointer affordance is unchanged');
    assert.match(ruleFor(css, '.clickable-avatar:hover'), /transform:\s*scale\(1\.1\)\s*;/,
        'hover transform cue is still present');
});

test('message avatar gains a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.clickable-avatar:focus-visible');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap|transform)\s*:/.test(focus), false,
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

test('avatars.css loads after reset.css so the scoped rule can override', () => {
    const entry = read('../../src/css/entry-main.css');
    assert.equal(entry.indexOf('./components/avatars.css') > entry.indexOf('./base/reset.css'), true);
});
