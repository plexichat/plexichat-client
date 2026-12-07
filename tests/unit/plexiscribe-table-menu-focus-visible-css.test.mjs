/**
 * WCAG 2.4.7 / 1.4.11 regression for the PlexiScribe table context menu
 * buttons. They are native <button> elements styled with `appearance: none`,
 * `border: 0` and a transparent fill, which removes the native focus ring.
 * Their only focus-adjacent styling was a `:hover` wash, so keyboard focus
 * relied solely on the global reset ring while every other borderless button
 * in the stylesheet carries an explicit token-backed `:focus-visible` rule.
 *
 * The fix adds a `--ring` outline on keyboard focus without touching the
 * resting chrome, the hover tint, or the existing forced-colors guard.
 * Tests inspect the stylesheets as text only (scalar/boolean, no DOM/deep diff).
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

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
    assert.ok(match, `${selector} not found in plexiscribe.css`);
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

const base = ruleFor('.plexiscribe-table-menu button');
const hover = ruleFor('.plexiscribe-table-menu button:hover');
const focus = ruleFor('.plexiscribe-table-menu button:focus-visible');

test('menu buttons keep their borderless, appearance-none chrome', () => {
    assert.equal(/appearance:\s*none\s*;/.test(base), true);
    assert.equal(/border:\s*0\s*;/.test(base), true);
    assert.equal(/background:\s*transparent\s*;/.test(base), true);
    assert.equal(/background:\s*rgb\(99 102 241 \/ 0\.2\)\s*;/.test(hover), true,
        'pointer hover wash is unchanged');
});

test('keyboard focus has a token-backed ring', () => {
    assert.equal(/outline:\s*none\s*;/.test(focus), false,
        'focus must not drop the outline');
    assert.equal(/outline:\s*2px solid var\(--ring\)\s*;/.test(focus), true,
        'focus uses the theme-aware --ring token');
    assert.equal(/outline-offset:\s*1px\s*;/.test(focus), true,
        'the ring is inset so the floating menu cannot clip it');
    assert.equal(/--ring:\s*var\(--accent(-ink)?\)\s*;/.test(tokens), true,
        '--ring remains an existing theme-aware token');
});

test('forced-colors keeps the menu focus ring visible', () => {
    const guard = /@media \(forced-colors: active\)\s*\{[\s\S]*?\.plexiscribe-table-menu button:focus-visible[\s\S]*?outline:\s*2px solid CanvasText\s*;/.exec(css);
    assert.ok(guard, 'a forced-colors guard redraws the menu focus ring');
    assert.equal(/@media \(forced-colors: active\)/.test(css), true,
        'existing forced-colors guards remain intact');
});
