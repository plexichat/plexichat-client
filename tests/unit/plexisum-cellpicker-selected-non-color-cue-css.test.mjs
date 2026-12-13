/**
 * WCAG 1.4.1 (Use of Color) regression for the PlexiSum on-grid cell-picker's
 * selected cell (`.plexisum-cellpicker-cell.is-selected` in
 * src/css/suite/plexisum.css).
 *
 * showCellPicker() toggles `.is-selected` and sets aria-selected/aria-pressed
 * on click, but the visible A1 address label is identical in either state and
 * the selected rule only changed background / border / ink colour. Worse,
 * `.plexisum-cellpicker-cell:hover` paints the very same accent border, so a
 * picked cell and a hovered cell differed only by fill hue. A greyscale or
 * colour-blind sighted reader could not tell which cell was picked (the ARIA
 * attribute only helps assistive tech). The fix pins a small Phosphor check
 * glyph before the address as a shape cue and leaves every original colour
 * token and the cell geometry untouched.
 *
 * Scalar string/attribute assertions only — no DOM or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url),
    'utf8',
);

/** Brace-balanced declaration body of the first rule whose text starts with marker. */
function blockAfter(source, marker) {
    const at = source.indexOf(marker);
    assert.ok(at !== -1, `${marker} not found`);
    const open = source.indexOf('{', at + marker.length);
    assert.ok(open !== -1, `no rule block after ${marker}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block after ${marker}`);
}

const selected = '.plexisum-cellpicker-cell.is-selected';
const hover = '.plexisum-cellpicker-cell:hover';

test('picked cell keeps its original colour tokens (no restyle)', () => {
    const active = blockAfter(css, selected);
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(active), true,
        'the accent border must stay untouched');
    assert.equal(/background:\s*var\(--accent\)\s*;/.test(active), true,
        'the accent fill must stay untouched');
    assert.equal(/color:\s*var\(--text-on-accent,\s*#000\)\s*;/.test(active), true,
        'the on-accent ink must fall back to the token luminance (#000), not white');
    assert.equal(/background:\s*var\(--bg-secondary\)\s*;/.test(blockAfter(css, '.plexisum-cellpicker-cell')), true,
        'the base cell fill must stay untouched');
});

test('selection shares its accent edge with hover, so colour alone cannot mark it', () => {
    const active = blockAfter(css, selected);
    const hoverRule = blockAfter(css, hover);
    assert.equal(/border-color:\s*var\(--accent\)\s*;/.test(hoverRule), true,
        'hover paints the same accent edge');
    assert.equal(/(box-shadow|outline|font-weight|transform)\s*:/.test(active), false,
        'the selected rule itself carries no shape/typographic cue');
});

test('picked cell exposes a Phosphor check glyph as a non-colour cue', () => {
    const cue = blockAfter(css, `${selected}::before`);
    assert.equal(cue.includes('content: "\\f33e";'), true,
        'the cue must render the Phosphor check glyph');
    assert.equal(cue.includes('font-family: Phosphor, sans-serif;'), true,
        'the cue must use the Phosphor icon font');
    assert.equal(cue.includes('color: var(--text-on-accent, #000);'), true,
        'reuse the existing on-accent ink token with its dark fallback');
    assert.equal(cue.includes('margin-right: 2px;'), true,
        'the glyph sits just before the A1 address');
});

test('unpicked cells carry no glyph cue', () => {
    assert.equal(blockAfter(css, '.plexisum-cellpicker-cell').includes('\\f33e'), false,
        'the base cell rule must carry no glyph cue');
    assert.equal(blockAfter(css, hover).includes('\\f33e'), false,
        'the hover rule must carry no glyph cue');
});
