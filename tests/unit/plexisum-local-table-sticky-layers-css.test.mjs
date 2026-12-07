/**
 * Sticky-layer regression for the local PlexiSum viewer grid.
 *
 * As committed, the rule that pins the column-header band
 * (`position: sticky; top: 0`) applied to every `th`, including the
 * row-number gutter cells. Each gutter cell was therefore pinned to the TOP
 * edge as well as the left edge, so while scrolling the row numbers piled up
 * on the top-left corner and painted over the header row (the corner cell
 * showed the last pinned row number instead of staying blank). Every sticky
 * surface also shared `z-index: 1`, so the column headers painted over the
 * corner on horizontal scroll. Only `thead th` may pin vertically; the corner
 * must outrank the header band, which must outrank the gutter.
 *
 * Plain-text CSS assertions only -- no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

function zIndexOf(block, selector) {
    const match = block.match(/z-index:\s*(\d+)\s*;/);
    assert.ok(match, `missing numeric z-index for ${selector}`);
    return Number(match[1]);
}

test('only the header band pins to the top edge', () => {
    const header = blockFor('.plexisum-local-table thead th');
    assert.match(header, /position:\s*sticky\s*;/);
    assert.match(header, /top:\s*0\s*;/);

    const gutter = blockFor('.plexisum-local-row-head');
    assert.match(gutter, /position:\s*sticky\s*;/);
    assert.match(gutter, /left:\s*0\s*;/);
    assert.doesNotMatch(
        gutter,
        /(^|[;{\s])top\s*:/,
        'row-number gutter must stick horizontally only, or its cells pile up on the top edge',
    );
});

test('the corner outranks the header band, which outranks the gutter', () => {
    const gutterZ = zIndexOf(blockFor('.plexisum-local-row-head'), 'row gutter');
    const headerZ = zIndexOf(blockFor('.plexisum-local-table thead th'), 'header band');
    const cornerZ = zIndexOf(
        blockFor('.plexisum-local-table thead .plexisum-local-corner'),
        'corner cell',
    );
    assert.ok(cornerZ > headerZ, 'the doubly-pinned corner must paint above the header band');
    assert.ok(headerZ > gutterZ, 'the header band must paint above the row-number gutter');
});
