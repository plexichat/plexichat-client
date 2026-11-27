/**
 * WCAG 1.4.10 reflow guard for the PlexiScribe comments-panel meta row.
 *
 * `.plexiscribe-comment-meta` is a flex row: the server-supplied author
 * name (`.plexiscribe-comment-author`, from
 * artifact.payload.comments[].author_name) followed by the timestamp
 * (`.plexiscribe-comment-time`). author_name is escaped but otherwise
 * arbitrary and is typically one unbreakable token, so as a flex child with
 * the default min-width:auto it fixed the row's min-content width. At the
 * 320px CSS width produced by 400% zoom a long name widened the row and
 * pushed the timestamp out of the fixed-width comments panel. Let the name
 * shrink and ellipsize and keep the timestamp unsqueezed.
 *
 * Read the stylesheet and renderer source directly — scalar/attribute
 * assertions only, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const COMMENTS_CSS = fileURLToPath(new URL('../../src/css/features/plexiscribe.css', import.meta.url));
const ANNOTATIONS_JS = fileURLToPath(new URL('../../src/js/plexiscribe/annotations.js', import.meta.url));
const css = fs.readFileSync(COMMENTS_CSS, 'utf8');
const js = fs.readFileSync(ANNOTATIONS_JS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = selector + ' {';
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, 'unbalanced CSS block for: ' + selector);
    return plain.slice(open + 1, close);
}

test('comment meta stays a gap-spaced flex row with a timestamp sibling', () => {
    const meta = blockFor('.plexiscribe-comment-meta');
    assert.match(meta, /display:\s*flex\b/, 'author + timestamp stay one flex row');
    assert.match(meta, /gap:\s*6px\b/, 'row keeps its existing gap');
    assert.match(blockFor('.plexiscribe-comment-time'), /font-size:/, 'timestamp rule is intact');
});

test('comment author stays on one line and clips with an ellipsis', () => {
    const author = blockFor('.plexiscribe-comment-meta .plexiscribe-comment-author');
    assert.match(author, /white-space:\s*nowrap\b/, 'name stays on one line');
    assert.match(author, /overflow:\s*hidden\b/, 'name clips to its box');
    assert.match(author, /text-overflow:\s*ellipsis\b/, 'name ellipsizes when it cannot fit');
});

test('comment author can shrink below its min-content width', () => {
    const author = blockFor('.plexiscribe-comment-meta .plexiscribe-comment-author');
    assert.match(
        author,
        /min-width:\s*0\b/,
        'flex author child must shrink below its min-content word so the timestamp stays inside the panel',
    );
});

test('timestamp never shrinks out of the row', () => {
    const time = blockFor('.plexiscribe-comment-time');
    assert.match(time, /flex-shrink:\s*0\b/, 'timestamp remains visible beside a long author name');
});

test('live markup mounts the server author before the timestamp in the meta row', () => {
    assert.match(js, /artifact\s*&&\s*artifact\.payload/, 'comments load from the server artifact payload');
    assert.match(js, /pl\s*&&\s*Array\.isArray\(pl\.comments\)/, 'author_name value is server-controlled');
    assert.match(js, /className = "plexiscribe-comment-meta"/, 'meta flex row is emitted in live JS');
    assert.match(js, /who\.className = "plexiscribe-comment-author"/, 'author is the shrinking flex child');
    assert.match(js, /who\.textContent = \(c\.author_name/, 'server author name is the author child');
    assert.match(js, /when\.className = "plexiscribe-comment-time"/, 'timestamp is the sibling child');
    assert.match(js, /meta\.appendChild\(who\)/, 'author mounted in meta row');
    assert.match(js, /meta\.appendChild\(when\)/, 'timestamp mounted after author in the same row');
});
