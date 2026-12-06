// Regression: the Plexisum formula error tooltip is a fixed 340px-wide,
// max-60vh-tall overlay (`.plexisum-formula-error-tooltip`). Its show() used
// to write
//   left = Math.min(cellRect.right, innerWidth - 340)
//   top  = cellRect.bottom + 4
// unconditionally. The top had no upper bound and no flip, so an error in a
// cell near the bottom of the viewport rendered the explanation below the
// fold with its causes/jump links unreachable; the horizontal clamp used a
// hard-coded 340px guess and had no lower bound. Placement now goes through a
// pure scalar helper that keeps the anchored placement when it fits, flips
// above the cell when that has room, and otherwise clamps the measured tooltip
// fully inside the viewport. Every assertion is a scalar/boolean geometry
// check; no DOM is constructed or deep-diffed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { resolveFormulaErrorTooltipPosition } = await import(
    '../../src/js/suite/apps/plexisum/formula-engine/error-explain.js'
);

const viewport = { width: 1200, height: 800 };
const tooltip = { width: 340, height: 240 };

test('keeps the common placement right of and below the cell', () => {
    const cell = { left: 100, right: 180, top: 100, bottom: 120 };
    const pos = resolveFormulaErrorTooltipPosition(cell, tooltip, viewport);
    assert.equal(pos.left, 180, 'common-case left is unchanged (cell.right)');
    assert.equal(pos.top, 124, 'common-case top is unchanged (cell.bottom + 4)');
});

test('flips above the cell when opening below would clip the tooltip', () => {
    // below = 720 + 4 = 724; 724 + 240 = 964 > 792. Cell top 700 leaves
    // 700 - 240 - 4 = 456 for the flipped placement.
    const cell = { left: 100, right: 180, top: 700, bottom: 720 };
    const pos = resolveFormulaErrorTooltipPosition(cell, tooltip, viewport);
    assert.equal(pos.top, 456, 'tooltip flips above the cell');
    assert.equal(pos.top + tooltip.height <= viewport.height - 8, true,
        'flipped tooltip stays inside the viewport');
});

test('clamps the right edge using the measured tooltip width', () => {
    // Old code clamped with a fixed 340px guess; here the measured width is
    // used. Max left is 1200 - 340 - 8 = 852.
    const cell = { left: 1120, right: 1180, top: 100, bottom: 120 };
    const pos = resolveFormulaErrorTooltipPosition(cell, tooltip, viewport);
    assert.equal(pos.left, 852, 'left is clamped against the measured width');
    assert.equal(pos.left + tooltip.width <= viewport.width - 8, true,
        'clamped tooltip stays inside the viewport on the right');
});

test('clamps the left edge when the cell is partially off-screen', () => {
    const cell = { left: -80, right: -20, top: 100, bottom: 120 };
    const pos = resolveFormulaErrorTooltipPosition(cell, tooltip, viewport);
    assert.equal(pos.left, 8, 'left never goes negative');
    assert.equal(pos.left >= 8, true, 'tooltip left edge stays inside the viewport');
});

test('clamps into view when neither vertical side has room', () => {
    // 600px tooltip on a 500px viewport: below (120 + 4) overflows and above
    // (100 - 600 - 4) is negative, so the tooltip takes the largest in-view top.
    const short = { width: 900, height: 500 };
    const tall = { width: 340, height: 600 };
    const cell = { left: 100, right: 180, top: 100, bottom: 120 };
    const pos = resolveFormulaErrorTooltipPosition(cell, tall, short);
    assert.equal(pos.top, 8, 'tooltip clamped to the smallest safe in-view top');
    assert.equal(pos.top >= 8, true, 'top never goes negative');
});

test('normalizes degenerate measurements to finite, safe scalars', () => {
    const pos = resolveFormulaErrorTooltipPosition(
        { left: NaN, right: undefined, top: NaN, bottom: undefined },
        { width: NaN, height: undefined },
        { width: 0, height: 0 },
    );
    assert.equal(Number.isFinite(pos.left), true, 'left is finite');
    assert.equal(Number.isFinite(pos.top), true, 'top is finite');
    assert.equal(pos.left >= 0, true, 'left is never negative');
    assert.equal(pos.top >= 0, true, 'top is never negative');
});

test('show() routes placement through the helper', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexisum/formula-engine/error-explain.js', import.meta.url),
        'utf8',
    );
    assert.equal(source.includes('(rect.bottom || 0) + 4'), false,
        'the old unconditional top assignment is gone');
    assert.equal(source.includes('(globalThis.innerWidth || 1280) - 340'), false,
        'the old hard-coded horizontal clamp is gone');
    assert.equal(source.includes('resolveFormulaErrorTooltipPosition('), true,
        'show() uses the scalar placement helper');
});
