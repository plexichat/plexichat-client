/**
 * Windows High Contrast / `forced-colors: active` regression for the two
 * pressed/active controls that previously signalled their state with author
 * colour alone:
 *
 *   - `.plexiscribe-findbar .find-option[aria-pressed="true"]` (Aa / ab| find
 *     options) in plexiscribe.css, and
 *   - `.suite-rail-item.active` (also `aria-current="page"`) in suite-shell.css.
 *
 * Both base rules mark the state with an author colour/background (and the rail
 * item sets `border: none`), all of which forced-colors collapses to the system
 * Canvas palette. Without a forced-colors block the pressed/active item is
 * visually identical to its siblings and the state disappears, even though the
 * semantic `aria-pressed` / `aria-current` attributes are still present.
 *
 * Tests inspect the stylesheets as text only (scalar/boolean assertions, no
 * DOM, no deep object diffs). Removing either forced-colors rule fails a test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const findCss = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);
const shellCss = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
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

/** Declaration body of the first forced-colors block containing `selector`. */
function forcedColorsBlockFor(source, selector) {
    const marker = '@media (forced-colors: active)';
    let start = source.indexOf(marker);
    assert.notEqual(start, -1, 'expected a forced-colors media block');
    while (start !== -1) {
        const open = source.indexOf('{', start);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    const body = source.slice(open + 1, i);
                    if (body.includes(selector)) return body;
                    break;
                }
            }
        }
        start = source.indexOf(marker, start + 1);
    }
    throw new Error(`forced-colors block covering ${selector} not found`);
}

const findSelector = '.plexiscribe-findbar .find-option[aria-pressed="true"]';
const railSelector = '.suite-rail-item.active';
const railCurrentSelector = '.suite-rail-item[aria-current="page"]';

test('pressed find option relies on author colours with no surviving edge', () => {
    const base = ruleFor(findCss, findSelector);
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(base), true,
        'pressed option relies on an author border colour');
    assert.equal(/background:\s*rgb\(99\s+102\s+241\s*\/\s*0\.14\)\s*;/.test(base), true,
        'pressed option relies on a translucent author background');
});

test('active suite rail item relies on author colours with no surviving edge', () => {
    const base = ruleFor(shellCss, railSelector);
    assert.equal(/background:\s*var\(--surface-selected\)\s*;/.test(base), true,
        'rail item relies on an author background token');
    assert.equal(/color:\s*var\(--accent(?:-ink)?\)\s*;/.test(base), true,
        'rail item relies on an author colour token');
    const railBase = ruleFor(shellCss, '.suite-rail-item');
    assert.equal(/border:\s*none\s*;/.test(railBase), true,
        'rail item base rule has no border to survive forced-colors');
});

test('forced-colors redraws the pressed find option with system colours and an edge', () => {
    const block = forcedColorsBlockFor(findCss, findSelector);

    assert.equal(block.includes(findSelector), true,
        `${findSelector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed option a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 2px CanvasText edge keeps the pressed state distinct on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('forced-colors redraws the active suite rail item with system colours and an edge', () => {
    const block = forcedColorsBlockFor(shellCss, railSelector);

    for (const selector of [railSelector, railCurrentSelector]) {
        assert.equal(block.includes(selector), true,
            `${selector} is covered by the forced-colors rule`);
    }
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active rail item a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 2px CanvasText edge keeps the active state distinct on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    for (const [source, selector] of [[findCss, findSelector], [shellCss, railSelector]]) {
        const baseIndex = source.indexOf(`${selector} {`);
        assert.notEqual(baseIndex, -1, `${selector}: base rule not found`);
        const mediaIndex = source.indexOf('@media (forced-colors: active)', baseIndex);
        assert.equal(mediaIndex > baseIndex, true,
            `${selector}: the forced-colors block must come after the base rule`);
    }
});
