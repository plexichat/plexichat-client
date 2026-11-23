// Regression: the whiteboard comment popup (.whiteboard-note-popup,
// position:fixed) was positioned with
//   left = Math.min(innerWidth - 280, Math.max(8, x + 14))
//   top  = Math.max(8, y - 20)
// The top path had only a lower clamp, so a note near the bottom of the board
// drew the whole editor below the fold, and the left path guessed a hard-coded
// 280px instead of the popup's measured width. Positioning now runs through a
// pure scalar helper that clamps both axes against the measured size. Every
// assertion is a scalar/boolean geometry check; no DOM is constructed.
import test from 'node:test';
import assert from 'node:assert/strict';

import { clampOverlayToViewport } from '../../src/js/whiteboard/minimap-notes.js';

const MARGIN = 8;

test('keeps the preferred position when the popup already fits', () => {
    assert.equal(clampOverlayToViewport(120, 180, 800), 120);
    assert.equal(clampOverlayToViewport(40, 260, 1200), 40);
});

test('clamps a bottom-edge note popup fully inside the viewport', () => {
    // Old `Math.max(8, y - 20)` with y = 900 left the popup at top = 880 on an
    // 800px-tall viewport, putting the 180px editor almost entirely below the
    // fold. The upper bound must bring the measured box back into view.
    const size = 180;
    const viewport = 800;
    const top = clampOverlayToViewport(880, size, viewport);
    assert.equal(top, viewport - size - MARGIN);
    assert.equal(top >= MARGIN, true, 'lower bound respected');
    assert.equal(top + size <= viewport - MARGIN, true, 'popup bottom stays inside the viewport');
});

test('clamps the left edge against the measured width, not a hard-coded guess', () => {
    // 1000px viewport, popup actually 320px wide (CSS can change the 260px
    // default). The old `innerWidth - 280` guess gave 720, leaving 40px of the
    // popup past the right edge. The measured clamp allows at most 672.
    const width = 320;
    const viewport = 1000;
    const left = clampOverlayToViewport(900, width, viewport);
    assert.equal(left, viewport - width - MARGIN);
    assert.equal(left + width <= viewport - MARGIN, true, 'popup right edge stays inside the viewport');
});

test('clamps a negative coordinate up to the inset', () => {
    assert.equal(clampOverlayToViewport(-40, 180, 800), MARGIN);
});

test('normalizes degenerate measurements to finite, safe scalars', () => {
    assert.equal(clampOverlayToViewport(NaN, 180, 800), MARGIN);
    assert.equal(clampOverlayToViewport(50, NaN, 800), 50);
    // Oversized box: largest in-view top collapses to the inset, never negative.
    assert.equal(clampOverlayToViewport(50, 900, 800), MARGIN);
    assert.equal(Number.isFinite(clampOverlayToViewport(Infinity, 0, 0)), true);
});
