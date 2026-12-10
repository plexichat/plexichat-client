/**
 * Regression: the tooltip caret ignored the resolved bubble geometry.
 *
 * tooltip.js positions the bubble with resolveTooltipPosition(), which clamps
 * it into the viewport and can flip it to the other side of the trigger. The
 * caret, however, stayed at the bubble's midpoint and on the requested side:
 * near a screen edge it pointed at empty space, and after a flip it pointed
 * away from the trigger. resolveTooltipCaret() now derives both from the
 * resolved position, and tooltips.css consumes the horizontal shift through a
 * custom property whose 0px fallback keeps the centred default.
 *
 * Scalar assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { attachTooltip, resolveTooltipCaret } = await import('../../src/js/ui/tooltip.js');

const bubble = { width: 200, height: 40 };
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('centred bubble keeps the caret at its midpoint', () => {
    const anchor = { left: 100, top: 300, width: 20, height: 20, bottom: 320 };
    const position = { left: 10, top: 252 }; // 110 - 200 / 2
    const caret = resolveTooltipCaret(anchor, bubble, position, 'top');
    assert.equal(caret.shift, 0);
    assert.equal(caret.placement, 'top');
});

test('right-clamped bubble slides the caret towards the trigger', () => {
    const anchor = { left: 1180, top: 400, width: 20, height: 20, bottom: 420 };
    const position = { left: 1000, top: 352 }; // clamped: 1200 - 200
    const caret = resolveTooltipCaret(anchor, bubble, position, 'top');
    // Trigger centre 1190 sits 190px into the bubble; the caret half-width
    // keeps it 10px from the rounded corner, so the shift is 190 - 100.
    assert.equal(caret.shift, 90);
});

test('left-clamped bubble slides the caret towards the trigger', () => {
    const anchor = { left: 10, top: 300, width: 18, height: 18, bottom: 318 };
    const position = { left: 0, top: 252 };
    const caret = resolveTooltipCaret(anchor, bubble, position, 'top');
    assert.equal(caret.shift, -81); // offset 19 - 100
});

test('caret stays off the bubble corners for anchors past an edge', () => {
    const anchor = { left: -50, top: 300, width: 20, height: 20, bottom: 320 };
    const position = { left: 0, top: 252 };
    const caret = resolveTooltipCaret(anchor, bubble, position, 'top');
    assert.equal(caret.shift, -90); // clamped to the 10px inset
});

test('flipped bubble mirrors the caret to the anchor-facing edge', () => {
    const anchor = { left: 100, top: 780, width: 20, height: 20, bottom: 800 };
    const position = { left: 10, top: 732 }; // flipped above the trigger
    const caret = resolveTooltipCaret(anchor, bubble, position, 'bottom');
    assert.equal(caret.placement, 'top');
});

test('unflipped bubble keeps the requested side', () => {
    const anchor = { left: 100, top: 300, width: 20, height: 20, bottom: 320 };
    const caret = resolveTooltipCaret(anchor, bubble, { left: 10, top: 328 }, 'bottom');
    assert.equal(caret.placement, 'bottom');
});

test('zero-width bubble degrades to an unshifted caret', () => {
    const anchor = { left: 1180, top: 400, width: 20, height: 20, bottom: 420 };
    const caret = resolveTooltipCaret(anchor, { width: 0, height: 0 }, { left: 1000, top: 352 }, 'top');
    assert.equal(caret.shift, 0);
});

test('tooltips.css applies the shift with an unchanged centred fallback', () => {
    const css = readFileSync(
        new URL('../../src/css/components/tooltips.css', import.meta.url),
        'utf8',
    );
    const shared = css.match(
        /\.pcx-tooltip--top::after\s*,\s*\.pcx-tooltip--bottom::after\s*\{([\s\S]*?)\}/,
    );
    assert.ok(shared, 'a shared caret rule must cover both placements');
    assert.match(shared[1], /left:\s*50%\s*;/, 'centred baseline is unchanged');
    assert.match(
        shared[1],
        /transform:\s*translateX\(var\(--pcx-tooltip-caret-shift,\s*0\)\)\s+rotate\(45deg\)\s*;/,
        'caret shift is consumed with a 0px fallback before the 45deg rotation',
    );
});

test('position() writes the resolved side and shift onto the live bubble', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const button = document.createElement('button');
    document.body.appendChild(button);
    button.getBoundingClientRect = () => ({
        left: 1180, top: 400, width: 20, height: 20, bottom: 420, right: 1200,
    });

    const cleanup = attachTooltip(button, 'Edge');
    const tip = document.querySelector('[role="tooltip"]');
    tip.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 200, height: 40, right: 200, bottom: 40,
    });

    button.dispatchEvent(new window.Event('focus'));
    await flush();

    assert.equal(tip.style.left, '1000px', 'bubble is right-clamped');
    assert.match(tip.className, /pcx-tooltip--top/, 'caret stays on the anchor-facing edge');
    assert.equal(
        tip.style.getPropertyValue('--pcx-tooltip-caret-shift'),
        '90px',
        'caret shift tracks the trigger inside the clamped bubble',
    );

    cleanup();
    button.remove();
});
