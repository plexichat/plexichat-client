/**
 * WCAG 1.4.10 reflow guard for the pinned-messages header row.
 *
 * `.pinned-message-header` is a flex row: the server-supplied author name in
 * `.pinned-author` followed by the sibling `.pinned-time`. `author_username`
 * is escaped but otherwise arbitrary and typically has no spaces, so a long
 * name is one unbreakable min-content word. As a flex child `.pinned-author`
 * had no `min-width: 0`, so its automatic minimum size kept the whole word:
 * the header widened past `.modal-content` (which clips paint) and the
 * timestamp was pushed off the visible area at 400% zoom / narrow viewports.
 *
 * Fix: let the author shrink and give the token a wrap opportunity; keep the
 * timestamp from shrinking out of the row. Scalar/attribute assertions only,
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const VOICE_CSS = fileURLToPath(new URL('../../src/css/features/voice.css', import.meta.url));
const ACTIONS_JS = fileURLToPath(new URL('../../src/js/modules/messages/message-actions.js', import.meta.url));
const css = fs.readFileSync(VOICE_CSS, 'utf8');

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

test('pinned header stays a gap-spaced flex row with a timestamp sibling', () => {
    const row = blockFor('.pinned-message-header');
    assert.match(row, /display:\s*flex\b/, 'author + timestamp stay a flex row');
    assert.match(row, /align-items:\s*center\b/, 'row stays centre aligned');
    assert.match(row, /gap:\s*var\(--space-sm\)/, 'row keeps its token-backed gap');
});

test('pinned author can shrink below its min-content word', () => {
    const author = blockFor('.pinned-author');
    assert.match(author, /min-width:\s*0\b/, 'author flex child can shrink below its min-content width');
    assert.match(author, /overflow-wrap:\s*anywhere\b/, 'unbreakable username gets a wrap opportunity');
});

test('pinned timestamp never shrinks out of the row', () => {
    const time = blockFor('.pinned-time');
    assert.match(time, /flex-shrink:\s*0\b/, 'timestamp remains visible beside a long author name');
});

test('live markup mounts the raw username before the timestamp in the pinned row', () => {
    const js = fs.readFileSync(ACTIONS_JS, 'utf8');
    assert.ok(js.includes('class="pinned-message-header"'), 'header row is emitted in live JS');
    assert.ok(js.includes('class="pinned-author">${escapeHtml(msg?.author_username'), 'server-supplied username is the author flex child');
    assert.ok(js.includes('class="pinned-time"'), 'timestamp is the sibling child');
});
