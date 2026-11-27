/**
 * A11Y regression: the PlexiScribe revision-history filter's "no results"
 * message was rewritten with textContent on every keystroke but carried no
 * live-region semantics, so a screen reader never learned that a filter
 * produced zero matches. It is now a polite, atomic status region.
 * Scalar/source assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url);
const source = await readFile(SOURCE, 'utf8');

function emptyMessageBlock() {
    const i = source.indexOf("empty.className = 'plexiscribe-history-empty'");
    assert.ok(i >= 0, 'history filter empty-message element must exist');
    const start = source.lastIndexOf('if (!visible.length)', i);
    const end = source.indexOf('list.appendChild(empty)', i);
    assert.ok(start >= 0 && end > start, 'empty-message block is bounded');
    return source.slice(start, end);
}

test('history filter no-results message is a polite live status region', () => {
    const block = emptyMessageBlock();
    assert.match(block, /setAttribute\('role',\s*'status'\)/, 'no-results copy needs a status role');
    assert.match(block, /setAttribute\('aria-live',\s*'polite'\)/, 'no-results copy must be announced politely');
    assert.match(block, /setAttribute\('aria-atomic',\s*'true'\)/, 'whole message must be read atomically');
});

test('history filter still writes both no-results messages as text', () => {
    const block = emptyMessageBlock();
    assert.match(block, /'No versions match that filter\.'/, 'filtered-empty copy is still written as text');
    assert.match(block, /'No saved revisions yet\. Edits are recorded as you type\.'/, 'never-filtered copy is still written as text');
});
