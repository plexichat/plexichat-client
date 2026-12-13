/**
 * Narrow-viewport guard for the right-anchored PlexiStash card "More actions"
 * dropdown.
 *
 * `.plexistash-card-menu` is `position: absolute; right: 0` with a 142px
 * min-width and no width cap. It is right-anchored to `.plexistash-card-menu-wrap`
 * (`right: 6px`), and the menu builder in `home-view.js` sets no left/right
 * clamp, so a menu whose rows need more than the available viewport width has
 * no way to stay inside the viewport (WCAG 1.4.10 reflow). The fix keeps 142px
 * as the preferred floor and caps the used width to the viewport minus the
 * 16px gutters used by the other dropdowns:
 *   max-width: calc(100vw - 16px);
 *
 * A follow-up caps the 142px floor itself with min(142px, calc(100vw - 16px)):
 * bare, min-width wins over max-width below a 158px viewport, forcing a
 * 142px used width wider than the viewport (see the height-cap sibling test).
 *
 * Reads the stylesheet as text — scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url),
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

test('the card menu is still right-anchored with a 142px floor', () => {
    const block = blockFor('.plexistash-card-menu');
    assert.match(block, /position:\s*absolute\s*;/);
    assert.match(block, /right:\s*0\s*;/);
    assert.match(block, /min-width:\s*min\(142px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/);
});

test('the card menu is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.plexistash-card-menu'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .plexistash-card-menu',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.plexistash-card-menu');
    assert.doesNotMatch(block, /max-width:\s*142px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
