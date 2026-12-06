// Regression: the Plexiscribe ribbon popover used to be placed unconditionally
// at `anchor.bottom + 6`. Near the bottom of the viewport its lower controls
// (Insert / Done / Save) were pushed off-screen, because the popover itself is
// capped at `max-height: 60vh` and has no flip/shift of its own. Placement now
// goes through `positionPopoverTop`, which keeps the "below" design when it
// fits, flips above the anchor when there is room, and otherwise clamps the
// box inside the viewport. All assertions are scalar/boolean geometry checks;
// no DOM construction or deep-diffing.
import test from 'node:test';
import assert from 'node:assert/strict';

const { positionPopoverTop } = await import(
    '../../src/js/plexiscribe/toolbar/popovers.js'
);

test('opens below the anchor unchanged when the popover fits', () => {
    const top = positionPopoverTop(126, 120, 300, 900);
    assert.equal(top === 126, true, 'preferred below-anchor top is preserved');
});

test('flips above the anchor when opening below would clip it', () => {
    // viewport 900: below-top 860 + 300 > 892. Anchor top 854 leaves room
    // above for 854 - 300 - 6 = 548, so the popover sits just above the button.
    const top = positionPopoverTop(860, 854, 300, 900);
    assert.equal(top === 548, true, 'popover flips above the anchor');
    assert.equal(top + 300 <= 900 - 8, true, 'flipped popover stays inside the viewport');
});

test('clamps into view when neither side has room', () => {
    // Anchor near the top with a popover taller than the space above: flipping
    // is impossible, so the box is clamped at its maximum in-view top instead
    // of overflowing the bottom edge.
    const top = positionPopoverTop(100, 94, 850, 900);
    assert.equal(top === 42, true, 'popover clamped to the largest in-view top');
    assert.equal(top >= 8, true, 'top never goes negative');
    assert.equal(top + 850 <= 900 - 8, true, 'clamped popover stays inside the viewport');
});

test('never returns a negative top for degenerate measurements', () => {
    assert.equal(positionPopoverTop(-20, 0, 300, 900) >= 8, true, 'negative preferred top clamped');
    assert.equal(positionPopoverTop(10, 10, 0, 0) >= 8, true, 'zero viewport still yields a safe top');
    assert.equal(Number.isFinite(positionPopoverTop(NaN, 10, 300, 900)), true, 'NaN input is normalized');
});
