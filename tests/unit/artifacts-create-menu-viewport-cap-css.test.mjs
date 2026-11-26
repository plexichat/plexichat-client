/**
 * Narrow-viewport guard for the right-anchored artifacts "+" create dropdown.
 *
 * `artifacts.js` appends `#artifacts-create-menu` to <body> and right-anchors
 * it to the trigger with `menu.style.right = window.innerWidth - rect.right`,
 * with no left floor. `.artifacts-create-menu` is `position: fixed` with a
 * 200px min-width and no width cap, so on a narrow viewport the menu's left
 * edge is pushed off-screen and its first items are unreachable
 * (WCAG 1.4.10 reflow). The fix keeps 200px as the preferred floor and caps
 * the used width to the viewport minus the 16px gutters used by the other
 * dropdowns:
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
    assert.match(block, /min-width:\s*200px\s*;/);
});

test('the create dropdown is right-anchored by the positioning module', () => {
    assert.match(
        js,
        /menu\.style\.right\s*=\s*window\.innerWidth\s*-\s*rect\.right/,
        'expected a right-edge anchor for #artifacts-create-menu',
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
