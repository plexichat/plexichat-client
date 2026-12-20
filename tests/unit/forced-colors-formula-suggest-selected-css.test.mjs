/**
 * Windows High Contrast / `forced-colors: active` formula-suggestion
 * selection regression.
 *
 * `.plexisum-formula-suggest-item` rows are the PlexiSum formula-bar
 * autocomplete listbox, rendered in workspace/editing.js. Arrow keys move
 * `aria-selected` between options and Enter/Tab insert the active one. The
 * highlighted option is marked only by an author background and an inset
 * box-shadow bar: forced-colors collapses author backgrounds to Canvas and
 * forces box-shadow to none, so the keyboard cursor becomes visually
 * identical to every sibling while Enter still inserts it.
 *
 * plexisum-univer.css now redraws the selected option with the
 * Highlight / HighlightText system pair plus a CanvasText edge inside a
 * forced-colors block, leaving the normal theme untouched.
 *
 * Tests inspect the stylesheet and module source as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum-univer.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url),
    'utf8',
);

const selector = ".plexisum-formula-suggest-item[aria-selected='true']";

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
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

/** Body of the forced-colors media block that covers `sel`. */
function forcedColorsBlockFor(source, sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = source.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = source.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('normal-theme selected suggestion relies on author fill plus a stripped shadow', () => {
    const base = ruleFor(css, '.plexisum-formula-suggest-item');
    const selected = ruleFor(css, selector);

    assert.equal(/(^|[^-;{])border(?:-(?:top|right|bottom|left))?\s*:/.test(base), false,
        'the base option has no border to survive forced-colors');
    assert.match(css,
        /\.plexisum-formula-suggest-item\[aria-selected='true'\],\s*\.plexisum-formula-suggest-item:hover\s*\{[^}]*background:\s*color-mix\(/,
        'the selected option shares an author background fill with hover');
    assert.equal(/box-shadow:\s*inset 3px 0 0 currentcolor\s*;/i.test(selected), true,
        'the shape cue is a box-shadow, which forced-colors forces to none');
    assert.equal(/(^|[^-;{])border(?:-(?:top|right|bottom|left))?\s*:/.test(selected), false,
        'the selected option has no real border to survive forced-colors');
});

test('forced-colors redraws the selected suggestion with system colours and an edge', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the selected option a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/outline:\s*2px solid CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the selected option distinct on a uniform Canvas');
    assert.equal(/outline-offset:\s*-2px\s*;/.test(block), true,
        'the edge must stay inside the row so the list scrollport cannot clip it');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('the visual state mirrors arrow-key selection, which Enter accepts', () => {
    assert.match(js,
        /option\.setAttribute\('aria-selected',\s*index === 0 \? 'true' : 'false'\)/,
        'the first option starts selected');
    assert.match(js,
        /option\.setAttribute\('aria-selected',\s*index === suggestState\.active \? 'true' : 'false'\)/,
        'arrow keys move aria-selected onto the active option');
    assert.match(js,
        /key === 'Enter' \|\| key === 'Tab'\) return applyFormulaSuggestion\(suggestState\.active\)/,
        'Enter/Tab inserts the visually selected option');
});
