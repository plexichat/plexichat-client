// Regression: the fixed IntelliSense overlays (completion list, signature
// help, hover docs) share positionNearCaret(), which used to write
//   left = Math.max(0, rect.left + 24)
//   top  = Math.max(0, rect.top + 24)
// unconditionally. The lower-only clamp kept a card on screen at the top/left
// but left the right/bottom edges unbounded: a 20-item completion list is
// several hundred pixels tall, so on a short viewport its lower suggestions
// were drawn below the fold and unreachable, and a wide signature card near
// the right edge was cut off. Placement now goes through a pure scalar helper
// that keeps the common below/right-of-editor look when it fits, flips above
// the anchor when that has room, and otherwise clamps the overlay inside the
// viewport. Every assertion is a scalar/boolean geometry check; no DOM is
// constructed or deep-diffed.
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveNearCaretPosition } from '../../src/js/plexiscript/intellisense-ux.js';

const viewport = { width: 1200, height: 800 };
const panel = { width: 240, height: 460 };

test('keeps the common placement below and right of the editor when it fits', () => {
    const anchor = { left: 40, top: 100 };
    const pos = resolveNearCaretPosition(anchor, panel, viewport);
    assert.equal(pos.left, 64, 'common-case left is unchanged (anchor.left + 24)');
    assert.equal(pos.top, 124, 'common-case top is unchanged (anchor.top + 24)');
});

test('clamps the right edge instead of clipping a wide overlay', () => {
    // Old code: left = 1180 + 24 = 1204, leaving the 240px card entirely
    // off-screen. max left is 1200 - 240 - 8 = 952.
    const anchor = { left: 1180, top: 100 };
    const pos = resolveNearCaretPosition(anchor, panel, viewport);
    assert.equal(pos.left, 952, 'left is clamped against the real overlay width');
    assert.equal(pos.left + panel.width <= viewport.width - 8, true,
        'clamped overlay stays inside the viewport horizontally');
});

test('flips above the anchor when opening below would clip the completion list', () => {
    // below-top 700 + 24 = 724, 724 + 460 = 1184 > 792. Anchor top 700 leaves
    // 700 - 460 - 24 = 216 for the flipped placement.
    const anchor = { left: 40, top: 700 };
    const pos = resolveNearCaretPosition(anchor, panel, viewport);
    assert.equal(pos.top, 216, 'overlay flips above the anchor');
    assert.equal(pos.top + panel.height <= viewport.height - 8, true,
        'flipped overlay stays inside the viewport');
});

test('clamps into view when neither side has room', () => {
    // Anchor top 100, a 600px-tall panel on a 500px viewport: below
    // (124 + 600) overflows and above (100 - 624) is negative, so the panel is
    // clamped to the largest in-view top (8, since it cannot fully fit).
    const short = { width: 900, height: 500 };
    const tall = { width: 240, height: 600 };
    const pos = resolveNearCaretPosition({ left: 40, top: 100 }, tall, short);
    assert.equal(pos.top, 8, 'overlay clamped to the smallest safe in-view top');
    assert.equal(pos.top >= 8, true, 'top never goes negative');
});

test('normalizes degenerate measurements to finite, safe scalars', () => {
    const pos = resolveNearCaretPosition(
        { left: NaN, top: undefined },
        { width: NaN, height: undefined },
        { width: 0, height: 0 },
    );
    assert.equal(Number.isFinite(pos.left), true, 'left is finite');
    assert.equal(Number.isFinite(pos.top), true, 'top is finite');
    assert.equal(pos.left >= 0, true, 'left is never negative');
    assert.equal(pos.top >= 0, true, 'top is never negative');
});
