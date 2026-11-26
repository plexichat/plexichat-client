/**
 * WCAG 1.4.1 (Use of Color) regression for the Settings layout-mode cards.
 *
 * `src/settings.html` renders a radiogroup of `.layout-mode-option` labels,
 * each clipping its native radio to 1px and drawing a `.layout-mode-card`.
 * The checked rule changed only `border-color` and `background` -- and the
 * `:hover` rule paints that exact same accent border -- so a greyscale or
 * colour-blind sighted reader could not tell which layout was selected.
 *
 * The fix pins a small Phosphor check glyph to the selected card as a shape
 * cue, leaving every original colour token untouched. This test reads the
 * stylesheet as text only (scalar/boolean, no DOM or deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/settings.css', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(css[prev])) prev -= 1;
        if (css[prev] === ',') continue;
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
    throw new Error(`${selector} not found in settings.css`);
}

test('checked layout card keeps its original colour tokens (no restyle)', () => {
    const checked = ruleFor('.layout-mode-option input:checked + .layout-mode-card');
    assert.equal(checked.includes('border-color: var(--accent)'), true,
        'the accent border must stay untouched');
    assert.equal(checked.includes('background: var(--bg-hover)'), true,
        'the selected fill must stay untouched');
});

test('checked state shares its accent edge with hover, so it needs a shape cue', () => {
    const checked = ruleFor('.layout-mode-option input:checked + .layout-mode-card');
    const hover = ruleFor('.layout-mode-card:hover');
    assert.equal(checked.includes('border-color: var(--accent)'), true);
    assert.equal(hover.includes('border-color: var(--accent)'), true,
        'hover paints the same edge: colour alone cannot mark the selection');
});

test('checked layout card exposes a Phosphor check glyph as a non-colour cue', () => {
    const cue = ruleFor('.layout-mode-option input:checked + .layout-mode-card::after');
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('position: absolute;'), true,
        'the glyph must be pinned to the card corner');
    assert.equal(cue.includes('top: var(--space-xs);'), true);
    assert.equal(cue.includes('right: var(--space-xs);'), true);
    assert.equal(cue.includes('color: var(--accent-ink);'), true,
        'reuse the existing themed accent ink token');
});

test('the card anchors the glyph and unselected cards carry none', () => {
    assert.equal(ruleFor('.layout-mode-card').includes('position: relative;'), true,
        'the card must anchor the absolutely positioned check');
    assert.equal(/\n\.layout-mode-card::after\s*\{/.test(css), false,
        'an unselected card must not carry the check');
    assert.equal(ruleFor('.layout-mode-card').includes('\\f33e'), false,
        'the base card rule must carry no glyph cue');
});
