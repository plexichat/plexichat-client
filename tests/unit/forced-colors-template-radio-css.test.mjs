/**
 * Windows High Contrast / `forced-colors: active` checked-template-radio
 * regression.
 *
 * `.template-option input:checked + .template-card` marks the chosen server
 * template only with an author border-color (`--accent`) and an author
 * background (`--bg-hover`). The native radio is `display: none`, so there is
 * no checked glyph to fall back on, and the base card keeps a neutral
 * `--border` edge. forced-colors collapses both author colours to the system
 * Canvas / CanvasText, so the checked card becomes visually identical to its
 * siblings and the selection disappears. modals-deferred.css now redraws the
 * checked card with the Highlight / HighlightText system colours plus a
 * CanvasText edge inside a forced-colors block, leaving the normal theme
 * alone.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no
 * DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/modals-deferred.css', import.meta.url),
    'utf8',
);

const selector = '.template-option input:checked + .template-card';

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

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1,
        'expected a forced-colors media block in modals-deferred.css');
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

test('normal-theme checked card is colour-only with no surviving edge', () => {
    const checked = ruleFor(css, selector);
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(checked), true,
        'checked state relies on an author border-color token');
    assert.equal(/background:\s*var\(--bg-hover\)\s*;/.test(checked), true,
        'checked state relies on an author background token');
    assert.equal(/(^|[^-])border\s*:/.test(checked), false,
        'the checked rule sets no real border/shape cue of its own');
    assert.equal(/box-shadow\s*:/.test(checked), false,
        'the checked rule has no box-shadow to survive forced-colors');

    const input = ruleFor(css, '.template-option input');
    assert.equal(/display:\s*none\s*;/.test(input), false,
        'the native radio stays keyboard-focusable (clipped, not display:none)');
    assert.equal(/clip-path:\s*inset\(50%\)\s*;/.test(input), true,
        'the native radio is clipped to 1px, so no checked glyph survives forced-colors');
});

test('forced-colors redraws the checked card with system colours and an edge', () => {
    const block = forcedColorsBlock(css);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the checked card a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the checked card distinct even on uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    const baseIndex = css.indexOf(`${selector} {`);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base rule');
    const checked = ruleFor(css, selector);
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(checked), true,
        'the base rule still uses its original theme token for border-color');
    assert.equal(/background:\s*var\(--bg-hover\)\s*;/.test(checked), true,
        'the base rule still uses its original theme token for background');
});
