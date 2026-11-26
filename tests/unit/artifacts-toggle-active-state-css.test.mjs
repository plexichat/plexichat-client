/**
 * Scalar CSS-text contract for the Artifacts header toggle's active state.
 *
 * `#artifacts-toggle-btn.active` is the only visual cue that the artifacts
 * pane is open; `syncToggleLabel()` in src/js/artifacts.js toggles the class
 * and mirrors it to `aria-expanded`. Its base rule signals the state with an
 * author ink (`color: var(--accent)`) and a translucent author fill
 * (`rgb(var(--accent-rgb), 0.15)`) only. In `forced-colors: active` both
 * collapse onto the system Canvas/CanvasText pair, so the toggled-on button
 * becomes visually identical to its header siblings even though its
 * `aria-expanded` is still true. A Highlight/HighlightText fill plus a
 * CanvasText edge keeps the state visible without relying on colour.
 *
 * No happy-dom DOM construction and no deep object diffs: the stylesheet is
 * read as plain text and asserted with scalar regex/boolean checks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/artifacts.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (brace-balanced). */
function ruleBody(selector) {
    const marker = selector + ' {';
    const at = css.indexOf(marker);
    assert.notEqual(at, -1, `${selector} not found in artifacts.css`);
    const open = css.indexOf('{', at);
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

/** Body of the forced-colors block that covers `selector`. */
function forcedColorsBody(selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        const open = css.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < css.length; i += 1) {
            if (css[i] === '{') depth += 1;
            else if (css[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    const body = css.slice(open + 1, i);
                    if (body.includes(selector)) return body;
                    break;
                }
            }
        }
    }
    throw new Error(`forced-colors block covering ${selector} not found`);
}

const selector = '#artifacts-toggle-btn.active';

test('the active toggle is marked only with author colours', () => {
    const base = ruleBody(selector);
    assert.match(base, /color:\s*var\(--accent\)\s*;/, 'active ink is an author token');
    assert.match(base, /background:\s*rgb\(var\(--accent-rgb\),\s*0\.15\)\s*;/,
        'active fill is a translucent author colour');
    assert.doesNotMatch(base, /\bborder\s*:/, 'the base active state has no surviving edge');
});

test('forced colors redraw the active toggle with system colours and an edge', () => {
    const block = forcedColorsBody(selector);
    assert.equal(block.includes(selector), true, 'the active toggle is covered');
    assert.match(block, /background:\s*Highlight\s*;/, 'Highlight gives a system fill');
    assert.match(block, /color:\s*HighlightText\s*;/, 'HighlightText keeps the glyph legible');
    assert.match(block, /border:\s*2px\s+solid\s+CanvasText\s*;/, 'a CanvasText edge survives on Canvas');
    assert.equal(block.includes('var(--'), false, 'author tokens are collapsed in forced colors');
});

test('the forced-colors rule follows the base rule and JS keeps the state semantic', () => {
    assert.equal(css.indexOf('@media (forced-colors: active)') > css.indexOf(selector + ' {'), true,
        'the override must come after the base rule');
    assert.match(js, /classList\.toggle\("active",\s*open\)/, 'JS still toggles the active class');
    assert.match(js, /setAttribute\("aria-expanded",\s*open\s*\?\s*"true"\s*:\s*"false"\)/,
        'the visual state still mirrors aria-expanded');
});
