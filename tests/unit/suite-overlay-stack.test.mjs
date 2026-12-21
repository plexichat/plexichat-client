/**
 * Semantics of the shared PlexiSuite overlay stack.
 *
 * Escape is arbitrated by opening order: only the topmost layer may claim it,
 * and claiming marks the event handled so a lower document listener that runs
 * later in the same dispatch cannot dismiss a second surface.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createOverlayLayer, openOverlayLayers } from '../../src/js/suite/shared/overlay-stack.js';

function escapeEvent(extra = {}) {
    return {
        key: 'Escape',
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        ...extra,
    };
}

test('layers stack in opening order and close from any position', () => {
    const picker = createOverlayLayer('picker');
    const palette = createOverlayLayer('palette');
    const cheatsheet = createOverlayLayer('cheatsheet');

    picker.open();
    palette.open();
    cheatsheet.open();
    assert.deepEqual(openOverlayLayers(), ['picker', 'palette', 'cheatsheet']);
    assert.equal(cheatsheet.isTop(), true);
    assert.equal(picker.isTop(), false);

    palette.close();
    assert.deepEqual(openOverlayLayers(), ['picker', 'cheatsheet']);
    assert.equal(cheatsheet.isTop(), true, 'closing a middle layer keeps the order');

    cheatsheet.close();
    picker.close();
    assert.deepEqual(openOverlayLayers(), []);
});

test('open and close are idempotent per layer', () => {
    const layer = createOverlayLayer('menu');
    layer.open();
    layer.open();
    assert.deepEqual(openOverlayLayers(), ['menu']);
    layer.close();
    layer.close();
    assert.deepEqual(openOverlayLayers(), []);
});

test('only the topmost layer claims Escape, and only once per event', () => {
    const picker = createOverlayLayer('picker');
    const palette = createOverlayLayer('palette');
    picker.open();
    palette.open();

    const event = escapeEvent();
    assert.equal(picker.claimEscape(event), false, 'a lower layer never claims Escape');
    assert.equal(event.defaultPrevented, false, 'a lower layer leaves the event untouched');
    assert.equal(palette.claimEscape(event), true, 'the topmost layer claims it');
    assert.equal(event.defaultPrevented, true, 'claiming marks the event handled');
    assert.equal(picker.claimEscape(event), false, 'a later lower handler cannot claim it again');

    palette.close();
    picker.close();
});

test('claimEscape ignores non-Escape and already-handled events', () => {
    const layer = createOverlayLayer('dialog');
    layer.open();

    assert.equal(layer.claimEscape(escapeEvent({ key: 'Enter' })), false);
    assert.equal(layer.claimEscape(escapeEvent({ defaultPrevented: true })), false);
    assert.equal(layer.claimEscape(null), false);
    assert.equal(layer.claimEscape(escapeEvent()), true);

    layer.close();
});
