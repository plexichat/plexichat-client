/**
 * Narrow-viewport guard for the right-anchored PlexiScribe proofing panel.
 *
 * `proofing-panel.js` appends `#plexiscribe-proofing-panel` to the editor's
 * parent (or <body>). The CSS rule is `position: absolute; right: 0; width:
 * 280px` with no left floor and no width cap, so on a viewport narrower than
 * the fixed 280px box the panel's left edge is pushed off-screen and its
 * proofing controls are unreachable (WCAG 1.4.10 reflow). The fix keeps 280px
 * as the preferred width and caps the used width to the viewport minus the
 * 16px gutters used by the other floating surfaces:
 *   max-width: calc(100vw - 16px);
 *
 * Reads the stylesheet as text — scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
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

test('the proofing panel is still a right-anchored fixed-width panel', () => {
    const block = blockFor('.plexiscribe-proofing-panel');
    assert.match(block, /position:\s*absolute\s*;/);
    assert.match(block, /right:\s*0\s*;/);
    assert.match(block, /width:\s*280px\s*;/);
});

test('the proofing panel is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.plexiscribe-proofing-panel'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .plexiscribe-proofing-panel',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.plexiscribe-proofing-panel');
    assert.doesNotMatch(block, /max-width:\s*280px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
