/**
 * WCAG 1.4.1 (Use of Color) regression for the artifact type filter chips.
 *
 * `src/js/artifacts.js` renders the `.artifact-type-btn` segmented control;
 * the selected chip receives `.active` plus `aria-selected="true"`. In
 * artifacts.css that class changed only background, ink and border colour,
 * while each chip keeps the same icon + text label in either state.
 * aria-selected only helps assistive tech, so a greyscale / colour-blind
 * sighted reader could not tell which type filter was active.
 *
 * The fix appends a small Phosphor check glyph via ::after using existing
 * tokens. The wash and border are untouched; the chip label and the glyph
 * both use the theme-aware --accent-ink counterpart of the --accent fill so
 * they clear AA on the light tint wash. This test reads the stylesheet as
 * text only (scalar/boolean, no DOM or deep diffs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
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
        // Skip a selector that is one item of a comma-grouped prelude.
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
    throw new Error(`${selector} not found in artifacts.css`);
}

test('active artifact type chip keeps its original colour tokens (no restyle)', () => {
    const active = ruleFor('.artifact-type-btn.active');
    assert.equal(active.includes('background: rgb(var(--accent-rgb), 0.15)'), true,
        'the accent tint fill must stay untouched');
    assert.equal(active.includes('color: var(--accent-ink)'), true,
        'the accent ink must stay untouched');
    assert.equal(active.includes('border-color: rgb(var(--accent-rgb), 0.35)'), true,
        'the accent border must stay untouched');
});

test('active chip exposes a check glyph as a non-colour cue', () => {
    const cue = ruleFor('.artifact-type-btn.active::after');
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('color: var(--accent-ink);'), true,
        'the cue must reuse the themed accent ink token');
});

test('the check glyph is scoped to the active chip only', () => {
    // A bare `.artifact-type-btn::after` would put a check on every chip.
    assert.equal(css.includes('.artifact-type-btn::after'), false,
        'an unselected chip must not carry the check');
    assert.equal(ruleFor('.artifact-type-btn').includes('\\f33e'), false,
        'the base chip rule must carry no glyph cue');
});
