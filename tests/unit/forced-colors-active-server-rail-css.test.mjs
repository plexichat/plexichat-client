/**
 * Windows High Contrast / `forced-colors: active` active-server regression.
 *
 * `.server-item.active` is the selected tile in the chat server rail. The only
 * distinguishing styles are an author accent fill, a contrast ink and a
 * box-shadow glow; the base tile has no real border. forced-colors collapses
 * the author fill/ink onto the Canvas / CanvasText pair and forces box-shadow
 * to none, so the active tile becomes visually identical to every inactive
 * tile even though server-list.js still marks it `.active` and
 * `aria-current="page"`. sidebar.css now redraws the selection with the
 * Highlight / HighlightText system colours inside a forced-colors block,
 * leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM
 * construction, no happy-dom deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const serverList = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-list.js', import.meta.url),
    'utf8',
);

const selector = '.server-item.active';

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

/** Declaration body of the first forced-colors block containing `sel`. */
function forcedColorsBlockFor(source, sel) {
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
                    if (body.includes(sel)) return body;
                    break;
                }
            }
        }
        start = source.indexOf(marker, start + 1);
    }
    throw new Error(`forced-colors block covering ${sel} not found`);
}

test('the active rail tile relies on author colour and shadow with no real edge', () => {
    const active = ruleFor(css, selector);
    const base = ruleFor(css, '.server-item');
    assert.match(active, /background:\s*var\(--accent\)\s*;/,
        'the selected tile is marked by an author accent fill');
    assert.match(active, /color:\s*var\(--color-primary-contrast/,
        'and an author contrast ink');
    assert.match(active, /box-shadow:/,
        'the glow is a shadow, which forced-colors strips');
    const edge = /(^|\n)\s*(border(?:-(?:top|right|bottom|left))?(?:-(?:width|style|color))?|outline(?:-(?:width|style|color|offset))?)\s*:/;
    assert.doesNotMatch(active, edge,
        'no border/outline survives forced-colors as a shape cue');
    assert.doesNotMatch(base, edge,
        'the base tile has no border or outline either');
});

test('server-list.js marks the current tile with aria-current as well as .active', () => {
    assert.ok(serverList.includes("item.classList.add('active')"),
        'the rail still uses the active class');
    assert.ok(serverList.includes("item.setAttribute('aria-current', 'page')"),
        'and exposes the same state semantically');
});

test('forced-colors redraws the active tile with system colours', () => {
    const block = forcedColorsBlockFor(css, selector);
    assert.match(block, /background-color:\s*Highlight\s*;/,
        'the fill is redrawn with the Highlight system colour');
    assert.match(block, /color:\s*HighlightText\s*;/,
        'the ink is redrawn with HighlightText so the glyph stays readable');
    assert.match(block, /\.server-item\[aria-current="page"\]/,
        'the semantic current hook gets the same treatment');
});

test('the forced-colors fill keeps an inline server icon background-image', () => {
    const block = forcedColorsBlockFor(css, selector);
    assert.doesNotMatch(block, /(^|\n)\s*background\s*:/,
        'the shorthand would reset background-image and hide the server icon');
});

test('the normal theme is left untouched', () => {
    const block = forcedColorsBlockFor(css, selector);
    assert.doesNotMatch(block, /var\(--accent/,
        'the forced-colors override must not reuse author colour tokens');
    assert.match(ruleFor(css, selector), /background:\s*var\(--accent\)\s*;/,
        'the base active rule keeps its original fill');
    assert.doesNotMatch(block, /(^|\n)\s*\.server-item\s*\{/,
        'the override is scoped to the selected tile, not every rail tile');
});
