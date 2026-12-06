/**
 * UI-165: friend-list rows are focusable custom controls (role="button",
 * tabindex="0" in friends/lists/friends.js and self.js) with a `cursor: pointer`
 * base and a `:hover` background cue, but friends.css had no component-level
 * `:focus-visible` rule. The token-backed, layout-neutral ring is restored
 * here; accented rows keep their inset bar and the global forced-colors
 * CanvasText outline still wins. Stylesheet/JS text and scalar assertions
 * only - no happy-dom, no DOM-node deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/friends.css');
const friendsJs = read('../../src/js/friends/lists/friends.js');
const selfJs = read('../../src/js/friends/lists/self.js');
const reset = read('../../src/css/base/reset.css');
const vars = read('../../src/css/base/variables.css');
const entry = read('../../src/css/entry-main.css');

/** Declaration block of an exact `selector { ... }` rule (brace-balanced). */
function ruleFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = at + selector.length + 1;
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

test('friend and self rows are keyboard-focusable custom controls with a pointer cue', () => {
    assert.match(
        friendsJs,
        /item\.setAttribute\('role', 'button'\);[\s\S]{0,80}?item\.setAttribute\('tabindex', '0'\);/,
        'friend rows are role="button" / tabindex="0" divs',
    );
    assert.match(
        selfJs,
        /item\.setAttribute\('role', 'button'\);[\s\S]{0,80}?item\.setAttribute\('tabindex', '0'\);/,
        'self row is a role="button" / tabindex="0" div',
    );
    assert.match(ruleFor(css, '.friend-item'), /cursor:\s*pointer\s*;/,
        'pointer affordance is unchanged');
    assert.match(ruleFor(css, '.friend-item:hover'),
        /background:\s*var\(--bg-hover\)\s*;/, 'hover background cue is still present');
});

test('friend rows gain a token-backed, layout-neutral focus ring', () => {
    const focus = ruleFor(css, '.friend-item:focus-visible');
    assert.match(focus, /outline:\s*none\s*;/,
        'component overrides the normal-theme global outline at its specificity');
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'keyboard focus uses the documented --focus-ring token');
    assert.equal(/\b(?:padding|margin|width|height|border|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry - the ring is layout-neutral');
});

test('accented rows keep their inset bar alongside the focus ring', () => {
    assert.match(ruleFor(css, '.friend-item.friend-request'),
        /box-shadow:\s*inset 3px 0 0 var\(--accent\)\s*;/);
    for (const sel of ['.friend-item.friend-request:focus-visible',
                       '.friend-item.self-item:focus-visible']) {
        const body = ruleFor(css, sel);
        assert.match(body, /var\(--focus-ring\)/, `${sel} keeps the focus ring`);
        assert.match(body, /inset 3px 0 0 var\(--accent\)/, `${sel} keeps the accent bar`);
    }
});

test('the --focus-ring token is documented as a >=2px double ring', () => {
    assert.match(vars,
        /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)\s*;/);
});

test('forced-colors CanvasText outline still survives', () => {
    const fcAt = reset.indexOf('@media (forced-colors: active)');
    assert.notEqual(fcAt, -1, 'reset.css forced-colors block missing');
    const focusAt = reset.indexOf(':focus-visible', fcAt);
    const close = reset.indexOf('}', focusAt);
    assert.match(reset.slice(focusAt, close), /outline:\s*2px solid CanvasText\s*!important\s*;/,
        'global forced-colors outline beats the component box-shadow');
});

test('friends.css loads after reset.css so the scoped rule can override', () => {
    assert.equal(entry.indexOf('./features/friends.css') > entry.indexOf('./base/reset.css'), true);
});
