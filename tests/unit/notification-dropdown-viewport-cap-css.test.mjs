/**
 * Narrow-viewport guard for the notification dropdown.
 *
 * `.notification-dropdown` is `position: absolute; right: 0; width: 360px` in
 * its base rule, with no width cap. On a viewport narrower than that fixed
 * width (the 320px CSS width produced by 400% zoom) the right-anchored box
 * hangs off the left edge and its first items are unreachable (WCAG 1.4.10
 * reflow). The rule that widens it (`body.mobile-layout .notification-dropdown`)
 * is applied by JS at runtime, so the stylesheet itself must also keep the
 * base box inside the viewport.
 *
 * The fix keeps 360px as the preferred desktop width and caps the used width
 * to the viewport minus the 8px gutters used by the other popovers:
 *   max-width: calc(100vw - 16px);
 *
 * Reads the stylesheet directly — scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url),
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

test('the dropdown keeps its fixed 360px preferred width', () => {
    assert.match(blockFor('.notification-dropdown'), /width:\s*360px\s*;/);
});

test('the dropdown is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.notification-dropdown'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .notification-dropdown',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.notification-dropdown');
    assert.doesNotMatch(block, /max-width:\s*360px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
