/**
 * Windows High Contrast / `forced-colors: active` recording-dot regression.
 *
 * `.recording-dot` (the pulsing red dot in the voice recording indicator) marks
 * the "currently recording" state purely with an author background
 * (`var(--error)`); the base rule has no border or outline. forced-colors
 * collapses author backgrounds to the system Canvas colour, so the dot becomes
 * invisible and the recording affordance disappears. user-panel.css now
 * redraws the dot with a Highlight system-colour fill and a CanvasText edge
 * inside a forced-colors block, leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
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
        'expected a forced-colors media block in user-panel.css');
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

const selector = '.recording-dot';

test('normal-theme recording dot is background-only with no surviving edge', () => {
    const active = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--error\)\s*;/.test(active), true,
        'recording dot relies on an author background token');
    assert.equal(/\bborder(-(top|right|bottom|left))?\s*:/.test(active), false,
        'recording dot has no real border to survive forced-colors');
    assert.equal(/outline\s*:/.test(active), false,
        'recording dot has no outline to survive forced-colors');
});

test('forced-colors redraws the dot with a system colour and an edge', () => {
    const block = forcedColorsBlock(css);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the dot a distinguishable system-colour fill');
    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the dot visible on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base rule');
    assert.equal(
        /background:\s*var\(--error\)\s*;/.test(ruleFor(css, selector)),
        true,
        'the base rule still uses its original theme token',
    );
});
