/**
 * Narrow-viewport guard for the right-anchored artifacts "+" create dropdown.
 *
 * `artifacts.js` appends `#artifacts-create-menu` to <body> and right-anchors
 * it to the trigger, floored at the shared 8px gutter. `.artifacts-create-menu`
 * is `position: fixed`; on a narrow viewport the bare 200px min-width defeated
 * the width cap (min-width wins over max-width) and pushed the menu's left
 * edge off-screen, so its first items were unreachable (WCAG 1.4.10 reflow).
 * The fix keeps 200px as the preferred floor, capped with min(), and caps
 * the used width to the viewport minus the 16px gutters used by the other
 * dropdowns:
 *   min-width: min(200px, calc(100vw - 16px));
 *   max-width: calc(100vw - 16px);
 *
 * Reads the stylesheet and the positioning module as text — scalar/attribute
 * assertions only, no DOM and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/features/artifacts.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const js = fs.readFileSync(
    new URL('../../src/js/artifacts.js', import.meta.url),
    'utf8',
);
const positioning = fs.readFileSync(
    new URL('../../src/js/ui/menu-viewport-clamp.js', import.meta.url),
    'utf8',
);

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

test('the create dropdown is still a fixed menu with a 200px floor', () => {
    const block = blockFor('.artifacts-create-menu');
    assert.match(block, /position:\s*fixed\s*;/);
    // The 200px floor is capped with min() so the bare floor cannot win
    // over max-width on sub-216px viewports (min-width beats max-width).
    assert.match(block, /min-width:\s*min\(200px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/);
});

test('the create dropdown is right-anchored by the positioning module', () => {
    assert.match(
        positioning,
        /menu\.style\.right\s*=\s*Math\.max\(gutter,\s*window\.innerWidth\s*-\s*rect\.right\)/,
        'expected an 8px-floored right-edge anchor in the shared clamp',
    );
    assert.match(
        positioning,
        /menu\.style\.top\s*=\s*Math\.max\(gutter,\s*top\)/,
        'expected the top edge floored to the same gutter',
    );
    assert.match(
        js,
        /placeMenuInViewport\(menu,\s*anchorBtn\)/,
        '#artifacts-create-menu must be placed through the shared clamp',
    );
});

test('the create dropdown is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.artifacts-create-menu'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .artifacts-create-menu',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.artifacts-create-menu');
    assert.doesNotMatch(block, /max-width:\s*200px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
