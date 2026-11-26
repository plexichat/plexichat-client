/**
 * Narrow-width overflow guard for bookmark rows.
 *
 * `#bookmarks-list` renders a user-supplied label (`.feature-item-title`) and a
 * message excerpt of up to 120 chars (`.feature-item-preview`). Either can be
 * a single unbreakable token — a pasted URL or code string. With the flex
 * parent shrinking to `min-width: 0` but no breaking rule on the children, that
 * token overflowed its box: the title pushed the row into the page's
 * horizontal scroll area, and the two-line-clamped preview silently clipped the
 * tail of the token.
 *
 * The fix lets long tokens break inside the row:
 *   overflow-wrap: anywhere;
 *
 * This is the same wrapping strategy used by the message-search snippet
 * (search-snippet-wrap-css.test.mjs) and only affects unbreakable content, so
 * normal, word-spaced text is laid out exactly as before on desktop.
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BOOKMARKS_CSS = fileURLToPath(new URL('../../src/css/features/bookmarks.css', import.meta.url));
const css = fs.readFileSync(BOOKMARKS_CSS, 'utf8');

/** Declaration body of an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

for (const selector of ['#bookmarks-list .feature-item-title', '#bookmarks-list .feature-item-preview']) {
    test(`${selector} breaks long unbreakable tokens instead of overflowing`, () => {
        const block = blockFor(selector);
        assert.match(
            block,
            /overflow-wrap:\s*anywhere\b/,
            'long URLs/code strings must wrap inside the row at narrow widths',
        );
        assert.doesNotMatch(
            block,
            /white-space:\s*nowrap\b/,
            'nowrap would prevent overflow-wrap from taking effect',
        );
    });
}

test('flex shrink guard and two-line clamp are preserved', () => {
    const content = blockFor('#bookmarks-list .feature-item-content');
    assert.match(content, /min-width:\s*0\b/, 'the flex child must still be allowed to shrink');

    const preview = blockFor('#bookmarks-list .feature-item-preview');
    assert.match(preview, /-webkit-line-clamp:\s*2\b/, 'desktop two-line clamp must stay');
    assert.match(preview, /overflow:\s*hidden\b/, 'preview must remain clamped to two lines');
});
