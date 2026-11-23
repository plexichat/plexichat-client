/**
 * Windows High Contrast / `forced-colors: active` active emoji/sticker picker
 * tab regression.
 *
 * `.emoji-tab.active` (a `role="tab"` with `aria-selected`) marks the selected
 * category only with an author background (`--bg-elevated`) and a subtle
 * `box-shadow`; the base rule has no border or outline. forced-colors collapses
 * author backgrounds to the system Canvas colour and strips box-shadows, so the
 * active tab becomes visually identical to its siblings and the selection
 * disappears. emoji-picker.css now redraws the active tab with the Highlight /
 * HighlightText system colours plus a CanvasText bottom edge inside a
 * forced-colors block, leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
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
    assert.notEqual(start, -1,
        'expected a forced-colors media block in emoji-picker.css');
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

const selector = '.emoji-tab.active';

test('normal-theme active tab is background+shadow only with no surviving edge', () => {
    const active = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--bg-elevated\)\s*;/.test(active), true,
        'active tab relies on an author background token');
    assert.equal(/box-shadow\s*:/.test(active), true,
        'active tab relies on a box-shadow that forced-colors strips');
    assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(active), false,
        'active tab has no real border to survive forced-colors');
    assert.equal(/outline\s*:/.test(active), false,
        'active tab has no outline to survive forced-colors');
});

test('forced-colors redraws the active tab with system colours and an edge', () => {
    const block = forcedColorsBlock(css);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active tab a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border-bottom:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the selected tab distinct on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base rule');
    assert.equal(
        /background:\s*var\(--bg-elevated\)\s*;/.test(ruleFor(css, selector)),
        true,
        'the base rule still uses its original theme token',
    );
});
