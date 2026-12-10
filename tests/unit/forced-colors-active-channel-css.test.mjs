/**
 * Windows High Contrast / `forced-colors: active` selected-channel regression.
 *
 * `.channel-item.active` marks the current channel only with an author
 * background (`--surface-selected`) and a font-weight bump; the base rule has
 * `border-left: none` and no other border. forced-colors collapses author
 * backgrounds to the system Canvas colour, so the selected channel becomes
 * visually identical to every other channel and the selection disappears.
 * sidebar.css now redraws the selection with the Highlight / HighlightText
 * system colours inside a forced-colors block, leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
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

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block in sidebar.css');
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

test('normal-theme active channel is background-only with no real border', () => {
    const active = ruleFor(css, '.channel-item.active');
    const base = ruleFor(css, '.channel-item');

    assert.equal(/background:\s*var\(--surface-selected\)\s*;/.test(active), true,
        'the selected state relies on an author background token');
    assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(active), false,
        'there is no real border on the active rule to survive forced-colors');
    assert.equal(/border-left:\s*none\s*;/.test(base), true,
        'the base rule explicitly suppresses the left edge');
});

test('forced-colors redraws the selected channel with system colours', () => {
    const block = forcedColorsBlock(css);

    assert.equal(/\.channel-item\.active\s*,/.test(block), true);
    assert.equal(/\.channel-item\[aria-current="page"\]/.test(block), true,
        'the semantic aria-current hook used by channels.js is covered too');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the selected row a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text/icons must stay legible on the Highlight fill');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const activeIndex = css.indexOf('.channel-item.active {');
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    assert.equal(mediaIndex > activeIndex, true,
        'the forced-colors block must come after the base active rule');
    assert.equal(
        /background:\s*var\(--surface-selected\)\s*;/.test(ruleFor(css, '.channel-item.active')),
        true,
        'the base active rule still uses its original theme token',
    );
});
