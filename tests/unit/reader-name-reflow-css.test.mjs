/**
 * WCAG 1.4.10 reflow guard for the message reader list (the "read by" popup).
 *
 * `.reader-item` is a flex row: a `flex-shrink: 0` avatar followed by the
 * user-supplied display name in `.reader-name`. The name is escaped for XSS
 * but is otherwise arbitrary, so a pasted token or a very long unbroken name
 * is a single min-content word. `.reader-name` clipped it with
 * `overflow: hidden` + `text-overflow: ellipsis` but, as a flex child, had no
 * `min-width: 0`: its automatic minimum size kept that whole word, so the row
 * widened past the popup and the tail of the name was cut off at ~320px or at
 * 200% text zoom (WCAG 1.4.10). The popup itself clips its contents, so the
 * overflow could not be scrolled into view either.
 *
 * Fix: let the flex child shrink with `min-width: 0` so the existing single-
 * line ellipsis engages and the whole row stays inside the popup. Normal,
 * word-spaced display names are laid out exactly as before.
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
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

test('reader row layout and single-line name clipping are preserved', () => {
    const row = blockFor('.reader-item');
    assert.match(row, /display:\s*flex\b/, 'avatar + name must stay a flex row');
    assert.match(row, /gap:/, 'avatar and name keep their spacing');

    const name = blockFor('.reader-name');
    assert.match(name, /white-space:\s*nowrap\b/, 'name must stay a single line');
    assert.match(name, /overflow:\s*hidden\b/, 'name must clip to its box');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'name must ellipsize when it cannot fit');
});

test('reader name has no fixed pixel width that forces the row past a narrow popup', () => {
    const name = blockFor('.reader-name');
    assert.doesNotMatch(name, /(?:^|[^-])width:\s*\d+px\b/, 'no fixed pixel width on the name');
    assert.doesNotMatch(name, /max-width:\s*\d+px\b/, 'no fixed pixel max-width on the name');
});

test('reader name can shrink so a long unbroken name ellipsizes in view', () => {
    const name = blockFor('.reader-name');
    assert.match(
        name,
        /min-width:\s*0\b/,
        'the flex name child must shrink below its min-content width so the ellipsis engages',
    );
});
