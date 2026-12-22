/**
 * Narrow-viewport guard for the inline-end-anchored suite settings dropdown.
 *
 * `.suite-settings-menu` is `position: absolute; inset-inline-end: 0` (the
 * physical right edge in LTR). The
 * `.suite-settings` anchor sits at the right end of the suite header; on a
 * narrow viewport the dropdown's left edge is pushed off-screen and its
 * first items are unreachable (WCAG 1.4.10 reflow). The bare 210px
 * min-width also defeated the earlier max-width below a 226px viewport
 * (min-width wins over max-width). The fix keeps 210px as the preferred
 * floor, capped with min(), and caps the used width to the viewport minus
 * the 16px gutters:
 *   min-width: min(210px, calc(100vw - 16px));
 *   max-width: calc(100vw - 16px);
 *
 * Reads the stylesheet directly — scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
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

test('the settings dropdown is still inline-end-anchored with a 210px floor', () => {
    const block = blockFor('.suite-settings-menu');
    assert.match(block, /position:\s*absolute\s*;/);
    assert.match(block, /inset-inline-end:\s*0\s*;/);
    // The 210px floor is capped with min() so the bare floor cannot win
    // over max-width on sub-226px viewports (min-width beats max-width).
    assert.match(block, /min-width:\s*min\(210px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/);
});

test('the settings dropdown is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.suite-settings-menu'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .suite-settings-menu',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.suite-settings-menu');
    assert.doesNotMatch(block, /max-width:\s*210px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
