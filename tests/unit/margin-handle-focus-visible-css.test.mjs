/**
 * WCAG 2.4.7 / 1.4.11 regression for the PlexiScribe print-ruler margin
 * handles. `ruler.js` renders two `role="slider"` handles with `tabIndex = 0`,
 * so they are keyboard focusable. Their only focus styling was grouped with
 * `:hover` and set `outline: none` plus a slightly stronger background tint —
 * a colour-only cue that is indistinguishable from hover and disappears in
 * greyscale / forced-colors. Keyboard users had no visible focus indication.
 *
 * The fix splits the focus rule out and adds an inset ring with the existing
 * theme-aware `--ring` token. The ruler clips overflow, so the ring is drawn
 * inside the handle. Resting state, grip and hover tint are left untouched.
 *
 * Tests inspect stylesheets as text only (scalar/boolean, no DOM/deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const tokens = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration body of the rule whose selector list contains `selector`. */
function ruleFor(selector) {
    const pattern = /(^|\})\s*([^{}]+?)\s*\{/g;
    let match;
    while ((match = pattern.exec(css)) !== null) {
        const prelude = match[2].replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (prelude.startsWith('@')) continue;
        const items = prelude.split(',').map((item) => item.trim());
        if (!items.includes(selector)) continue;
        const open = match.index + match[0].length - 1;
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
    assert.fail(`${selector} not found in plexiscribe.css`);
}

const handle = '.plexiscribe-margin-handle';
const base = ruleFor(handle);
const hover = ruleFor(`${handle}:hover`);
const focus = ruleFor(`${handle}:focus-visible`);
const grip = ruleFor(`${handle}::after`);

test('ruler handle rests with its original colour tokens, not a focus ring', () => {
    assert.equal(base.includes('width: 12px;'), true);
    assert.equal(base.includes('background: rgb(99 102 241 / 0.35);'), true);
    assert.equal(base.includes('border-left: 2px solid var(--accent);'), true);
    assert.equal(base.includes('border-right: 2px solid var(--accent);'), true);
    assert.equal(grip.includes('background: var(--accent);'), true);
    assert.equal(/outline\s*:/.test(base), false,
        'the resting handle must not carry a focus outline');
});

test('hover keeps its tint-only treatment', () => {
    assert.equal(hover.includes('background: rgb(99 102 241 / 0.55);'), true);
    assert.equal(/outline:\s*none\s*;/.test(hover), true,
        'pointer hover stays tint-only');
});

test('keyboard focus has a visible non-colour ring', () => {
    assert.equal(/outline:\s*none\s*;/.test(focus), false,
        'focus must not drop the outline the way hover does');
    assert.equal(/outline:\s*2px solid var\(--ring\)\s*;/.test(focus), true,
        'focus uses the theme-aware ring token');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(focus), true,
        'the ring is inset so the clipped ruler cannot hide it');
    assert.equal(/--ring:\s*var\(--accent(-ink)?\)\s*;/.test(tokens), true,
        '--ring must remain an existing theme-aware token');
});
