/**
 * Resting emoji/sticker picker height must track the dynamic viewport.
 *
 * `.emoji-picker` (shared by the emoji and sticker pickers) is a fixed
 * popover sized `min(350px, calc(100vh - 20px))`. On mobile browsers `100vh`
 * is the LARGE viewport -- the height with the address bar collapsed -- while
 * the visible page area is the dynamic `dvh`. On a short/landscape phone the
 * panel could therefore be taller than the screen. The panel clips its
 * overflow and the emoji/sticker grid is the scrollport, so the grid's bottom
 * edge ended up under the browser chrome: the last rows could not be scrolled
 * above it. The on-screen-keyboard override in responsive.css already pairs
 * its `vh` fallback with a `dvh` cap; this resting rule was the only
 * mobile-facing height cap left without the dvh line. Keep the `vh` line as
 * the fallback for engines without dvh and declare the `dvh` cap after it.
 *
 * Scalar stylesheet-text assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const PICKER = fs.readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
);
const RESPONSIVE = fs.readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the picker keeps the vh fallback and adds the dvh cap after it', () => {
    const rule = blockFor(PICKER, '.emoji-picker');
    const vh = rule.indexOf('height: min(350px, calc(100vh - 20px));');
    const dvh = rule.indexOf('height: min(350px, calc(100dvh - 20px));');
    assert.notEqual(vh, -1, 'the vh fallback stays for engines without dvh');
    assert.notEqual(dvh, -1, 'the dynamic viewport cap must be declared');
    assert.ok(vh < dvh, 'dvh must come after the vh fallback');
});

test('the 350px preference and clipping contract are untouched', () => {
    const rule = blockFor(PICKER, '.emoji-picker');
    assert.match(rule, /max-height:\s*350px\s*;/, 'preferred height unchanged');
    assert.match(rule, /position:\s*fixed\s*;/, 'still a fixed popover');
    assert.match(rule, /overflow:\s*hidden\s*;/, 'panel still clips to its own box');
    assert.doesNotMatch(rule, /!important/, 'no !important needed for a fallback pair');
});

test('the keyboard-open override keeps the same vh-then-dvh pair', () => {
    // Non-vacuity for the resting rule: the keyboard-open cap in
    // responsive.css already follows the convention this test now requires
    // of the resting rule.
    const rule = blockFor(RESPONSIVE, 'body.mobile-layout.keyboard-visible .emoji-picker');
    assert.match(rule, /height:\s*min\(350px,\s*calc\(100vh - var\(--keyboard-height,\s*0px\) - 20px\)\)\s*;/);
    assert.match(rule, /height:\s*min\(350px,\s*calc\(100dvh - var\(--keyboard-height,\s*0px\) - 20px\)\)\s*;/);
});
