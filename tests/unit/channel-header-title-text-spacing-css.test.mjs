/**
 * WCAG 1.4.12 (Text Spacing) guard for the channel sidebar title.
 *
 * `.channel-header h2` holds the current server name or "Direct Messages".
 * It is a single-line ellipsis container (`white-space: nowrap` +
 * `overflow: hidden` + `text-overflow: ellipsis`) and used to be capped with
 * `max-width: 160px`. At the default spacing the title fits, but a user who
 * applies the 1.4.12 override (line-height 1.5, letter-spacing 0.12em,
 * word-spacing 0.16em) widens "Direct Messages" to ~169px, so the cap clipped
 * the heading with no way to read it.
 *
 * Fix: drop the pixel cap and make the heading the flexible child
 * (`flex: 1; min-width: 0`) so it takes the header's spare room and only
 * ellipsises when the title genuinely cannot fit. Long server names still
 * truncate; ordinary short titles are laid out exactly as before.
 *
 * Reads the stylesheet directly - string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SIDEBAR_CSS = fileURLToPath(new URL('../../src/css/layout/sidebar.css', import.meta.url));
const css = fs.readFileSync(SIDEBAR_CSS, 'utf8');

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

test('channel header title keeps its single-line ellipsis', () => {
    const title = blockFor('.channel-header h2');
    assert.match(title, /white-space:\s*nowrap\b/, 'title must stay a single line');
    assert.match(title, /overflow:\s*hidden\b/, 'title must clip before it pushes the header buttons');
    assert.match(title, /text-overflow:\s*ellipsis\b/, 'long server names must still ellipsize');
});

test('channel header title can use the header width instead of a fixed pixel cap', () => {
    const title = blockFor('.channel-header h2');
    assert.doesNotMatch(
        title,
        /\bmax-width:\s*\d+px\b/,
        'a fixed pixel cap clips the title once WCAG 1.4.12 text spacing widens it',
    );
    assert.match(title, /flex:\s*1\b/, 'title must take the header room left by the action buttons');
    assert.match(
        title,
        /min-width:\s*0\b/,
        'title must shrink below min-content so the ellipsis engages instead of overflowing',
    );
});
