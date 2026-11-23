import test from 'node:test';
import assert from 'node:assert/strict';

// Pure scalar positioning for the shared tooltip bubble. No DOM is created or
// inspected here: the helper takes plain numbers and returns plain numbers, so
// the edge cases (which only manifest at viewport boundaries) are deterministic.
import { resolveTooltipPosition } from '../../src/js/ui/tooltip.js';

const viewport = { width: 1200, height: 800 };
const tip = { width: 200, height: 40 };

test('tooltip is clamped inside the right viewport edge', () => {
    const anchor = { left: 1180, top: 400, width: 20, height: 20, bottom: 420 };
    const { left } = resolveTooltipPosition(anchor, tip, 'top', viewport);
    assert.equal(typeof left, 'number');
    assert.equal(left + tip.width <= viewport.width, true,
        'a tooltip anchored near the right edge must not extend past it');
});

test('bottom-placed tooltip flips above when there is no room below', () => {
    const anchor = { left: 100, top: 780, width: 20, height: 20, bottom: 800 };
    const { top } = resolveTooltipPosition(anchor, tip, 'bottom', viewport);
    assert.equal(typeof top, 'number');
    assert.equal(top + tip.height <= anchor.top, true,
        'a bottom tooltip near the lower edge must flip above the trigger');
});

test('top-placed tooltip flips below when there is no room above', () => {
    const anchor = { left: 100, top: 4, width: 20, height: 20, bottom: 24 };
    const { top } = resolveTooltipPosition(anchor, tip, 'top', viewport);
    assert.equal(typeof top, 'number');
    assert.equal(top >= anchor.bottom, true,
        'a top tooltip near the upper edge must flip below the trigger');
});

test('common-case placement keeps the original centred/offset design', () => {
    const anchor = { left: 100, top: 300, width: 20, height: 20, bottom: 320 };
    const topPos = resolveTooltipPosition(anchor, tip, 'top', viewport);
    const bottomPos = resolveTooltipPosition(anchor, tip, 'bottom', viewport);
    // Old behaviour: left = max(0, centre); top = max(0, rect.top - tip.height - 8)
    // or rect.bottom + 8 for bottom placement. In open space none of that changes.
    assert.equal(topPos.left, 100 + 20 / 2 - tip.width / 2);
    assert.equal(topPos.top, 300 - tip.height - 8);
    assert.equal(bottomPos.top, 320 + 8);
});
