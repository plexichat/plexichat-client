/**
 * WCAG 2.4.7 (Focus Visible) regression for the server-template radios in
 * the Add Server modal (src/css/components/modals-deferred.css).
 *
 * `.template-option input` was `display: none`, which removes the native
 * radio from the tab order entirely: keyboard users could neither reach the
 * template radiogroup nor see any focus indication on the visible card.
 * The settings choice cards (.theme-option/.layout-mode-option) solve the
 * same pattern by clipping the input to 1px (keeping it focusable) and
 * drawing `box-shadow: var(--focus-ring)` on the sibling card under
 * `:focus-visible`. This file pins that treatment for the template cards,
 * including the forced-colors sibling outline.
 *
 * Scalar string assertions only -- no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals-deferred.css');
const vars = read('../../src/css/base/variables.css');
const html = read('../../src/app.html');

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)(\\s*)${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block');
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

const inputSel = '.template-option input';
const focusSel = '.template-option input:focus-visible + .template-card';

test('template radios are native radios in the Add Server modal radiogroup', () => {
    assert.equal(html.includes('role="radiogroup"'), true);
    assert.equal(html.includes('name="server-template"'), true);
    assert.equal(html.includes('class="template-option"'), true);
});

test('the radio is clipped to 1px, not display:none, so it stays focusable', () => {
    const input = ruleFor(css, inputSel);
    assert.equal(/display:\s*none\s*;/.test(input), false,
        'display:none would remove the radio from the tab order');
    assert.match(input, /position:\s*absolute\s*;/);
    assert.match(input, /width:\s*1px\s*;/);
    assert.match(input, /height:\s*1px\s*;/);
    assert.match(input, /overflow:\s*hidden\s*;/);
    assert.match(input, /clip-path:\s*inset\(50%\)\s*;/);
});

test('keyboard focus draws the token ring on the visible sibling card', () => {
    const focus = ruleFor(css, focusSel);
    assert.match(focus, /box-shadow:\s*var\(--focus-ring\)\s*;/,
        'focus-visible paints the shared --focus-ring token on the card');
    assert.equal(/\b(?:padding|margin|width|height|display|position|font-size|gap)\s*:/.test(focus), false,
        'focus rule changes no geometry');
    assert.match(vars, /--focus-ring:\s*0 0 0 2px var\(--bg-primary\),\s*0 0 0 4px var\(--ring\)/,
        '--focus-ring token stays intact');
});

test('forced-colors outlines the visible card instead of the clipped input', () => {
    const block = forcedColorsBlock(css);
    assert.equal(block.includes(focusSel), true,
        'forced-colors block covers the focus-visible sibling card');
    assert.match(block, /\.template-option input:focus-visible \+ \.template-card\s*\{[^}]*outline:\s*2px solid CanvasText\s*;/,
        'system-colour outline survives forced-colors');
    assert.equal(/var\(--/.test(block.slice(block.indexOf(focusSel))), false,
        'no author tokens relied on inside the forced-colors focus rule');
});

test('checked and hover card treatments are unchanged', () => {
    const checked = ruleFor(css, '.template-option input:checked + .template-card');
    assert.match(checked, /border-color:\s*var\(--accent\)\s*;/);
    assert.match(checked, /background:\s*var\(--bg-hover\)\s*;/);
    const hover = ruleFor(css, '.template-card:hover');
    assert.match(hover, /border-color:\s*var\(--accent\)\s*;/);
    const base = ruleFor(css, '.template-card');
    assert.match(base, /border:\s*2px solid var\(--border\)\s*;/);
});
