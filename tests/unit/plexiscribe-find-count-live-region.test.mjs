/**
 * Regression: the PlexiScribe Find & Replace dialog's match-count element was
 * a disabled button with no live-region semantics. Its text is rewritten with
 * "N matches" / "0 matches" on every search, replace and replace-all, so the
 * dynamic result count was never announced. It is now a polite status region.
 * Scalar/source assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = new URL('../../src/js/plexiscribe/dialogs.js', import.meta.url);
const source = await readFile(SOURCE, 'utf8');

function countDeclaration() {
    const i = source.indexOf('id="plexiscribe-find-count"');
    assert.ok(i >= 0, 'find-count element must be rendered in the dialog');
    const start = source.lastIndexOf('<', i);
    const end = source.indexOf('>', i);
    assert.ok(start >= 0 && end > start, 'find-count element tag is bounded');
    return source.slice(start, end + 1);
}

test('find result count is a polite live status region', () => {
    const tag = countDeclaration();
    assert.match(tag, /role="status"/, 'dynamic result count needs a status role');
    assert.match(tag, /aria-live="polite"/, 'result count must be announced politely');
});

test('find result count writes still target the announced element', () => {
    assert.match(
        source,
        /findCountEl\.textContent = String\(FIND_MATCHES\.length\) \+ " matches"/,
        'match count is still written as text',
    );
    assert.match(source, /findCountEl\.textContent = "0 matches"/,
        'no-results copy is still written as text');
});
