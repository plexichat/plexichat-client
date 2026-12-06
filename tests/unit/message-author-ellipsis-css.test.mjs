/**
 * WCAG 1.4.10 reflow guard for a message's author row.
 *
 * `.message-header` is a nowrap flex row: the user-supplied display name in
 * `.message-author` followed by the timestamp. `author_username` is escaped
 * but otherwise arbitrary and typically has no spaces, so a long name is a
 * single min-content word. As a flex child `.message-author` had no
 * `min-width: 0`, so its automatic minimum size kept that whole word: the
 * header widened past the clipped `.message-content` / message bubble and the
 * tail of the name ran off-screen at narrow widths or 200% text zoom.
 *
 * Fix: let the flex child shrink below its min-content width so the existing
 * single-line ellipsis (same treatment as `.member-name` / `.reader-name`)
 * keeps the whole row inside the bubble.
 *
 * Read the stylesheet and renderer source directly — scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const RENDERER_JS = fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url));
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

test('message header stays a token-spaced nowrap flex row', () => {
    const header = blockFor('.message-header');
    assert.match(header, /display:\s*flex\b/, 'author + timestamp stay a flex row');
    assert.match(header, /align-items:\s*baseline\b/, 'author and timestamp stay baseline aligned');
    assert.match(header, /gap:\s*var\(--space-sm\)/, 'row keeps its token-backed gap');
});

test('author name is clipped to one line with an ellipsis', () => {
    const author = blockFor('.message-author');
    assert.match(author, /white-space:\s*nowrap\b/, 'name stays on one line');
    assert.match(author, /overflow:\s*hidden\b/, 'name clips to its box');
    assert.match(author, /text-overflow:\s*ellipsis\b/, 'name ellipsizes when it cannot fit');
});

test('author name can shrink below its min-content width so the ellipsis engages', () => {
    const author = blockFor('.message-author');
    assert.match(
        author,
        /min-width:\s*0\b/,
        'the flex name child must shrink below its min-content width so the ellipsis engages',
    );
});

test('live markup mounts the raw username inside the message header row', () => {
    const js = fs.readFileSync(RENDERER_JS, 'utf8');
    assert.match(js, /class="message-header"/, 'header row is emitted in live JS');
    assert.match(js, /class="message-author clickable-author"/, 'author is the header flex child');
    assert.match(js, /escapeHtml\(message\.author_username/, 'raw username is the author text');
});
