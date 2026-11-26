/**
 * Windows High Contrast / `forced-colors: active` Friends-modal active-tab
 * regression.
 *
 * `.friend-tab.active` is the selected tab of the Friends modal in app.html.
 * Its only distinguishing styles are an author background (`--bg-secondary`)
 * and a text-colour change; the base `.friend-tab` sets `border: none` and
 * there is no box-shadow. forced-colors collapses author backgrounds to the
 * system Canvas colour and text ink to CanvasText, so the active tab becomes
 * visually identical to its siblings and the selection disappears even though
 * the .active class is still present. friends.css now redraws it with the
 * Highlight / HighlightText system colours plus a CanvasText bottom edge,
 * leaving the normal theme alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/friends.css', import.meta.url),
    'utf8',
);

const selector = '.friend-tab.active';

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

test('normal-theme active tab is author-colour only with no surviving edge', () => {
    const base = ruleFor(css, '.friend-tab');
    const active = ruleFor(css, selector);

    assert.equal(/border:\s*none\s*;/.test(base), true,
        'the base tab has no border to survive forced-colors');
    assert.equal(/background:\s*var\(--bg-secondary\)\s*;/.test(active), true,
        'the selected tab relies on an author background token');
    assert.equal(/(^|[^-;{])border(?:-(?:top|right|bottom|left))?\s*:/.test(active), false,
        'the selected tab has no real border (border-radius does not count)');
    assert.equal(/box-shadow\s*:/.test(active), false,
        'the selected tab has no box-shadow to survive forced-colors');
});

test('forced-colors redraws the active tab with system colours and an edge', () => {
    const block = forcedColorsBlockFor(css, selector);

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
    const baseIndex = css.indexOf(`${selector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active-tab rule');

    const active = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--bg-secondary\)\s*;/.test(active), true,
        'the base active tab still uses its original theme token for the fill');
    assert.equal(/(^|[^-;{])border(?:-(?:top|right|bottom|left))?\s*:/.test(active), false,
        'the base active tab gained no border');
});
