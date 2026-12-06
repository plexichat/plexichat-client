/**
 * Narrow-viewport guard for the PlexiSum edit-history popover.
 *
 * `.plexisum-history-panel` is `position: absolute; right: 16px; width: 320px`
 * with no width cap. Its base `.plexisum-panel` rule carries a capped width,
 * but `plexisum-univer.css` is imported after `plexisum.css`, so the fixed
 * 320px width wins. Below 352px of viewport (the 320px CSS width produced by
 * 400% zoom plus the 32px gutters) the right-anchored box hangs off the left
 * edge and its first controls are unreachable (WCAG 1.4.10 reflow).
 *
 * The fix keeps 320px as the preferred width and caps the used width to the
 * viewport minus both 16px gutters:
 *   max-width: calc(100vw - 32px);
 *
 * Reads the stylesheet directly — scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/suite/plexisum-univer.css', import.meta.url),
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

test('the history popover keeps its fixed 320px preferred width', () => {
    assert.match(blockFor('.plexisum-history-panel'), /width:\s*320px\s*;/);
});

test('the history popover is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.plexisum-history-panel'),
        /max-width:\s*calc\(100vw\s*-\s*32px\)/,
        'expected a viewport-relative max-width on .plexisum-history-panel',
    );
});

test('the cap is viewport-relative, not a second fixed width', () => {
    const block = blockFor('.plexisum-history-panel');
    assert.doesNotMatch(block, /max-width:\s*320px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});
