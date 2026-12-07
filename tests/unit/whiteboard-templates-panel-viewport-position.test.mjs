// Regression: the whiteboard template picker is a fixed, unbounded column of
// 17 buttons (~660px tall) with no max-height and no scroll. toggleTemplates()
// used to write `top = rect.bottom + 8` and
// `left = Math.min(rect.left, innerWidth - 220)` unconditionally, so on a short
// viewport most of the list was drawn below the fold and its lower templates
// were unreachable; the hard-coded 220px guess also had no lower bound.
// Placement now goes through a pure scalar helper that keeps the open-below /
// left-aligned look when it fits, flips above the button when that has room,
// and otherwise clamps the panel inside the viewport. Every assertion is a
// scalar/boolean geometry check; no DOM is constructed or deep-diffed.
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveTemplatePanelPosition } from '../../src/js/whiteboard/templates.js';

const viewport = { width: 1200, height: 800 };
const panel = { width: 226, height: 660 };

test('opens below and left-aligned with the button when the panel fits', () => {
    const anchor = { left: 40, top: 100, right: 240, bottom: 124 };
    const pos = resolveTemplatePanelPosition(anchor, panel, viewport);
    assert.equal(pos.top, 132, 'common-case top is unchanged (bottom + 8 gap)');
    assert.equal(pos.left, 40, 'common-case left stays aligned with the button');
});

test('flips above the button when opening below would clip the panel', () => {
    // below-top 732 + 660 = 1392 > 792; anchor top 700 leaves 700 - 660 - 8 = 32.
    const anchor = { left: 40, top: 700, right: 240, bottom: 724 };
    const pos = resolveTemplatePanelPosition(anchor, panel, viewport);
    assert.equal(pos.top, 32, 'panel flips above the button');
    assert.equal(pos.top + panel.height <= viewport.height - 8, true,
        'flipped panel stays inside the viewport');
});

test('clamps into view when neither side has room', () => {
    // Anchor mid-viewport: below (432 + 660) overflows, above (400 - 668) is
    // negative, so the panel is clamped to the largest in-view top (800-660-8=132).
    const anchor = { left: 40, top: 400, right: 240, bottom: 424 };
    const pos = resolveTemplatePanelPosition(anchor, panel, viewport);
    assert.equal(pos.top, 132, 'panel clamped to the largest in-view top');
    assert.equal(pos.top >= 8, true, 'top never goes negative');
    assert.equal(pos.top + panel.height <= viewport.height - 8, true,
        'clamped panel stays inside the viewport');
});

test('clamps the left edge instead of using the old 220px guess', () => {
    // Narrow 300px viewport: max left is 300 - 226 - 8 = 66. The old
    // `Math.min(rect.left, innerWidth - 220)` would have used 80 and pushed the
    // panel 6px past the right edge.
    const narrow = { width: 300, height: 800 };
    const anchor = { left: 280, top: 100, right: 480, bottom: 124 };
    const pos = resolveTemplatePanelPosition(anchor, panel, narrow);
    assert.equal(pos.left, 66, 'left is clamped against the real panel width');
    assert.equal(pos.left + panel.width <= narrow.width - 8, true,
        'clamped panel stays inside the viewport horizontally');
});

test('normalizes degenerate measurements to finite, safe scalars', () => {
    const pos = resolveTemplatePanelPosition(
        { left: NaN, top: undefined, right: null, bottom: Infinity },
        { width: NaN, height: undefined },
        { width: 0, height: 0 },
    );
    assert.equal(Number.isFinite(pos.left), true, 'left is finite');
    assert.equal(Number.isFinite(pos.top), true, 'top is finite');
    assert.equal(pos.left >= 0, true, 'left is never negative');
    assert.equal(pos.top >= 0, true, 'top is never negative');
});
