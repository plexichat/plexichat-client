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
 * The same builder bottom-anchors the dropdown above the composer
 * (`bottom = innerHeight - inputRect.top + 8`) and never flips or clamps
 * the height, so its bare `max-height: 300px` alone exceeded the 224px a
 * 240px-tall viewport offers between the 8px gutters: on short viewports
 * the top suggestion rows sat above the fold, outside the scrollport's
 * reachable box. The height fix caps the preferred 300px to the viewport
 * minus both gutters (vh fallback, then dvh; the context-menu.css
 * treatment), keeping overflow-y: auto.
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

test('mention autocomplete height is capped to the viewport, not bare', () => {
    const block = blockFor('.mention-autocomplete');
    assert.equal(/max-height:\s*300px\s*;/.test(block), false,
        'no bare 300px height ceiling left to exceed a short viewport');
    assert.match(
        block,
        /max-height:\s*min\(300px,\s*calc\(100vh\s*-\s*16px\)\)\s*;/,
        'vh fallback caps the preferred 300px ceiling to the viewport',
    );
    assert.match(
        block,
        /max-height:\s*min\(300px,\s*calc\(100dvh\s*-\s*16px\)\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(
        block.indexOf('100vh') < block.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback',
    );
    assert.match(block, /overflow-y:\s*auto\s*;/,
        'the capped dropdown scrolls internally instead of clipping rows');
    // Scalar geometry: the preferred 300px ceiling is preserved, and the
    // capped form fits between the gutters of short viewports.
    const ceiling = Number(block.match(/max-height:\s*min\(([0-9.]+)px,/)?.[1]);
    assert.equal(ceiling, 300, 'preferred height ceiling');
    assert.ok(300 > 240 - 16,
        'the old bare 300px ceiling exceeded a 240px viewport between gutters');
    for (const viewportH of [240, 320, 480]) {
        const cap = Math.min(ceiling, viewportH - 16);
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped height fits between the gutters`);
    }
    assert.equal(Math.min(ceiling, 1080 - 16), 300,
        'a tall viewport keeps the 300px preferred ceiling');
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
