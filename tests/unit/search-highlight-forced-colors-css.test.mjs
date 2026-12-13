/**
 * Windows High Contrast / `forced-colors: active` search-highlight regression.
 *
 * renderSearchResults() (message-ui.js) restores the backend's literal
 * <mark> tags as `<mark class="search-highlight">`. In the normal themes
 * voice.css tints that mark with a color-mix warning fill and --text-primary
 * ink. Under forced-colors both declarations are collapsed (the fill to
 * Canvas, the ink to CanvasText), so the matched term renders exactly like
 * the surrounding snippet and the highlight is lost (WCAG 1.4.1). voice.css
 * now redraws the mark inside a forced-colors block with the Highlight /
 * HighlightText system pair, leaving the normal themes untouched.
 *
 * Read the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readMessageUiSource } from './helpers/message-ui-source.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/voice.css');
const ui = readMessageUiSource();

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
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

/** Offset and body of every `@media (forced-colors: active)` block. */
function forcedColorsBlocks(source) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
    const blocks = [];
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (from < plain.length) {
        const at = plain.indexOf(marker, from);
        if (at === -1) break;
        const open = plain.indexOf('{', at);
        let depth = 0;
        let end = -1;
        for (let i = open; i < plain.length; i += 1) {
            if (plain[i] === '{') depth += 1;
            else if (plain[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors media block');
        blocks.push({ start: at, body: plain.slice(open + 1, end) });
        from = end + 1;
    }
    return blocks;
}

test('result rows really render the matched term as a .search-highlight mark', () => {
    assert.equal(ui.includes('<mark class="search-highlight">'), true,
        'message-ui.js must keep restoring the literal mark with the highlight class');
    assert.equal(ui.includes('/&lt;mark&gt;/g'), true,
        'the restoration must stay limited to the escaped literal opening tag');
});

test('normal themes keep the theme-aware highlight tint and ink', () => {
    const base = ruleFor(css, '.search-highlight');
    assert.match(base, /background:\s*color-mix\(in srgb, var\(--warning\) 18%, var\(--bg-primary\)\)\s*;/,
        'the token-backed warning tint is unchanged');
    assert.match(base, /color:\s*var\(--text-primary\)\s*;/,
        'the theme-aware foreground ink is unchanged');
});

test('forced-colors redraws the mark with the Highlight system pair', () => {
    const block = forcedColorsBlocks(css).find(({ body }) => body.includes('.search-highlight'));
    assert.ok(block, 'expected a forced-colors rule covering .search-highlight');
    const body = ruleFor(block.body, '.search-highlight');
    assert.match(body, /background:\s*Highlight\s*;/,
        'Highlight keeps the matched term distinct from the snippet');
    assert.match(body, /color:\s*HighlightText\s*;/,
        'HighlightText keeps the matched term legible on Highlight');
    assert.doesNotMatch(body, /var\(--/,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('the forced-colors rule follows the base rule and leaves it intact', () => {
    const baseAt = css.indexOf('.search-highlight {');
    const block = forcedColorsBlocks(css).find(({ body }) => body.includes('.search-highlight'));
    assert.ok(block, 'expected a forced-colors rule covering .search-highlight');
    assert.equal(block.start > baseAt, true,
        'the forced-colors override must come after the normal-theme rule');
});
