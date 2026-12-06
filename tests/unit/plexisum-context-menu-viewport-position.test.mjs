// Regression: the fixed PlexiSum cell context menu (.plexisum-context-menu)
// was positioned with
//   left = Math.max(4, Math.min(event.clientX, innerWidth - 180))
//   top  = Math.max(4, Math.min(event.clientY, innerHeight - items.length * 34 - 12))
// Both guesses ignore the menu's real size: a wide menu (long labels/shortcuts)
// clips past the right edge on narrow viewports, and a tall menu (many items,
// larger font, wrapped labels) clips past the bottom because `items.length*34`
// under-counts the measured height. Placement now runs through a pure scalar
// helper that clamps both axes against the measured box with an 8px margin.
// Every assertion is a scalar/boolean geometry check; no DOM is constructed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { clampContextMenuToViewport } = await import(
    '../../src/js/suite/apps/plexisum/workspace/editing.js'
);

const viewport = { width: 1000, height: 700 };
const menu = { width: 220, height: 320 };

test('keeps the common cursor placement when the menu already fits', () => {
    const pos = clampContextMenuToViewport(120, 140, menu, viewport);
    assert.equal(pos.left, 120, 'common-case left is unchanged (clientX)');
    assert.equal(pos.top, 140, 'common-case top is unchanged (clientY)');
});

test('clamps the right edge using the measured width, not the 180px guess', () => {
    // Old: left = min(950, 1000 - 180) = 820; a 220px-wide menu then reached
    // 1040, clipping 40px past the 1000px viewport. The measured clamp allows
    // at most 1000 - 220 - 8 = 772.
    const pos = clampContextMenuToViewport(950, 140, menu, viewport);
    assert.equal(pos.left, viewport.width - menu.width - 8);
    assert.equal(pos.left + menu.width <= viewport.width - 8, true,
        'menu right edge stays inside the viewport');
});

test('clamps the bottom edge using the measured height, not items.length * 34', () => {
    // A nine-item cell menu really measures 320px here, but the old
    // `items.length * 34 - 12` guess is 294px, so top was clamped only to
    // 700 - 294 = 406 and the menu bottom (726) fell below the fold. The
    // measured clamp allows at most 700 - 320 - 8 = 372.
    const pos = clampContextMenuToViewport(120, 690, menu, viewport);
    assert.equal(pos.top, viewport.height - menu.height - 8);
    assert.equal(pos.top + menu.height <= viewport.height - 8, true,
        'menu bottom edge stays inside the viewport');
});

test('clamps negative coordinates up to the inset on both axes', () => {
    const pos = clampContextMenuToViewport(-40, -20, menu, viewport);
    assert.equal(pos.left, 8);
    assert.equal(pos.top, 8);
});

test('normalizes degenerate measurements to finite, safe scalars', () => {
    const pos = clampContextMenuToViewport(NaN, Infinity, { width: NaN, height: undefined }, { width: 0, height: 0 });
    assert.equal(Number.isFinite(pos.left), true, 'left is finite');
    assert.equal(Number.isFinite(pos.top), true, 'top is finite');
    assert.equal(pos.left >= 0, true, 'left is never negative');
    assert.equal(pos.top >= 0, true, 'top is never negative');
    // Oversized box: the largest in-view coordinate collapses to the inset.
    const big = clampContextMenuToViewport(50, 50, { width: 1100, height: 900 }, viewport);
    assert.equal(big.left, 8);
    assert.equal(big.top, 8);
});

test('openContextMenu routes placement through the scalar helper', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url),
        'utf8',
    );
    assert.equal(source.includes('window.innerWidth - 180'), false,
        'the hard-coded horizontal guess is gone');
    assert.equal(source.includes('window.innerHeight - items.length * 34 - 12'), false,
        'the hard-coded vertical guess is gone');
    assert.equal(source.includes('clampContextMenuToViewport('), true,
        'placement uses the scalar clamp helper');
    assert.equal(source.includes('menu.offsetWidth'), true,
        'the horizontal clamp uses the measured width');
    assert.equal(source.includes('menu.offsetHeight'), true,
        'the vertical clamp uses the measured height');
});
