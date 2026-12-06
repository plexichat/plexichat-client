/**
 * WCAG 1.4.10 reflow guard for the reply indicator above the composer.
 *
 * `.reply-indicator` is a nowrap flex row: the "Replying to" label, the
 * server-supplied author name in `.reply-author`, a content preview and the
 * `.cancel-reply` button (`margin-left: auto`). `author_username` is escaped
 * but otherwise arbitrary and typically contains no spaces, so a long name
 * is one unbreakable min-content word. As a flex child `.reply-author` had
 * `white-space: nowrap` but no `min-width: 0`, so its automatic minimum size
 * kept the whole word: the row widened past the composer and pushed the
 * Cancel button off the clipped right edge. Let the name shrink and ellipsize.
 *
 * Read the stylesheet and renderer source directly — scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const MESSAGES_JS = fileURLToPath(new URL('../../src/js/messages.js', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');
const js = fs.readFileSync(MESSAGES_JS, 'utf8');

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

test('reply indicator keeps its gap-spaced flex row and trailing action', () => {
    const row = blockFor('.reply-indicator, .edit-indicator');
    assert.match(row, /display:\s*flex\b/, 'author, preview and action stay one flex row');
    assert.match(row, /align-items:\s*center\b/, 'row stays centre aligned');
    assert.match(row, /gap:\s*8px\b/, 'row keeps its existing gap');

    const cancel = blockFor('.cancel-reply, .cancel-edit');
    assert.match(cancel, /margin-left:\s*auto\b/, 'cancel button is the trailing row action');
});

test('reply author stays on one line and clips with an ellipsis', () => {
    const author = blockFor('.reply-author');
    assert.match(author, /white-space:\s*nowrap\b/, 'name stays on one line');
    assert.match(author, /overflow:\s*hidden\b/, 'name clips to its box');
    assert.match(author, /text-overflow:\s*ellipsis\b/, 'name ellipsizes when it cannot fit');
});

test('reply author can shrink below its min-content width so the ellipsis engages', () => {
    const author = blockFor('.reply-author');
    assert.match(
        author,
        /min-width:\s*0\b/,
        'the flex author child must shrink below its min-content width so the cancel button stays inside the row',
    );
});

test('live markup mounts the raw username before the cancel button in the reply row', () => {
    assert.match(js, /className = "reply-indicator"/, 'reply row is emitted in live JS');
    assert.match(
        js,
        /class="reply-author">\$\{escapeHtml\(message\.author_username/,
        'server-supplied username is the author flex child',
    );
    assert.match(js, /class="cancel-reply"/, 'cancel button is a sibling of the author child');
});
