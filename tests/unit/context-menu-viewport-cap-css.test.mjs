/**
 * Viewport cap for the fixed context menu (src/css/components/context-menu.css).
 *
 * `.context-menu` is `position: fixed` with a 200px min-width, no max-width
 * and no max-height. `show()` in src/js/ui/context-menu.js measures the
 * rendered menu and clamps left/top to an 8px margin, but clamping cannot
 * shrink the box: a nowrap long label, or a long item list, makes the menu
 * wider/taller than the viewport, so the clamped menu still runs past the
 * far edge and its right/bottom items are clipped and unreachable
 * (WCAG 1.4.10 reflow). The fix bounds the used size to the viewport minus
 * both 8px gutters, caps the 200px floor with min() so min-width cannot win
 * over max-width on sub-216px viewports, and scrolls vertically:
 *   min-width: min(200px, calc(100vw - 16px));
 *   max-width: calc(100vw - 16px);
 *   max-height: calc(100dvh - 16px);  (100vh fallback line first)
 *   overflow-y: auto;
 *
 * Scalar stylesheet assertions only - no DOM, no happy-dom, no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/context-menu.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('the context menu stays a fixed popover with its 200px preferred floor', () => {
    const block = blockFor('.context-menu');
    assert.match(block, /position:\s*fixed\s*;/);
    assert.match(block, /min-width:\s*min\(200px,\s*calc\(100vw\s*-\s*16px\)\)/);
    assert.match(block, /z-index:\s*var\(--z-context-menu\)\s*;/);
});

test('the context menu is capped to the viewport minus both 8px gutters', () => {
    const block = blockFor('.context-menu');
    assert.match(block, /max-width:\s*calc\(100vw\s*-\s*16px\)\s*;/);
    assert.match(block, /max-height:\s*calc\(100vh\s*-\s*16px\)\s*;/);
    assert.match(block, /max-height:\s*calc\(100dvh\s*-\s*16px\)\s*;/);
});

test('an over-tall menu scrolls instead of clipping its lower items', () => {
    assert.match(blockFor('.context-menu'), /overflow-y:\s*auto\s*;/);
});

test('the ellipsis label that the width cap bounds is still in place', () => {
    const label = blockFor('.context-menu-label');
    assert.match(label, /min-width:\s*0\s*;/);
    assert.match(label, /overflow:\s*hidden\s*;/);
    assert.match(label, /text-overflow:\s*ellipsis\s*;/);
    assert.match(label, /white-space:\s*nowrap\s*;/);
});

test('no uncapped fixed width/height is introduced', () => {
    const block = blockFor('.context-menu');
    assert.doesNotMatch(block, /(?:^|[;\n])\s*width:\s*\d+px\s*;/);
    assert.doesNotMatch(block, /(?:^|[;\n])\s*height:\s*\d+px\s*;/);
});
