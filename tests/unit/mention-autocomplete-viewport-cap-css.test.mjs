/**
 * Narrow-viewport guard for the @mention autocomplete dropdown.
 *
 * src/js/mentions.js gives the fixed-position dropdown
 * `width = Math.min(300, inputRect.width)` and, when its right edge overflows,
 * clamps `left = window.innerWidth - dropdownRect.width - 8`. There is no
 * matching left floor after that clamp: when the used width exceeds
 * `innerWidth - 8` (e.g. a composer spanning a narrow viewport at 400% zoom)
 * `left` becomes negative and the dropdown's first column is clipped
 * off-screen (WCAG 1.4.10 reflow).
 *
 * The fix caps the used width to the viewport minus the two 8px JS gutters:
 *   max-width: calc(100vw - 16px);
 * so the clamp can never place the dropdown left of x=8.
 *
 * Scalar CSS-contract check only: read the stylesheet as text and assert the
 * declaration. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/mentions.css', import.meta.url),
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

test('mention autocomplete keeps its 300px height cap', () => {
    assert.match(blockFor('.mention-autocomplete'), /max-height:\s*300px\s*;/);
});

test('mention autocomplete is capped to the viewport minus the 8px JS gutters', () => {
    assert.match(
        blockFor('.mention-autocomplete'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .mention-autocomplete',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.mention-autocomplete');
    assert.doesNotMatch(block, /max-width:\s*300px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
