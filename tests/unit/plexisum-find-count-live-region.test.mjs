/**
 * UX-ZA156 regression: the PlexiSum local-viewer Find & Replace panel rewrites
 * its "N matches across M sheet(s)" / "No matches found." result count on
 * every Find, Replace and Replace all. The .psch-status node was an unguarded
 * aria-live region with no role=status and no aria-atomic, so identical
 * repaints could churn the region and re-announce stale count text. It is now
 * a polite atomic status region and the count write goes through a guard.
 * Scalar / source-attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/local-viewer/search-replace.js', import.meta.url),
    'utf8',
);

function statusSetup() {
    const marker = "    const status = document.createElement('div');";
    const endMarker = "    status.textContent = 'Enter a query and choose Find all.';";
    const start = SRC.indexOf(marker);
    assert.ok(start >= 0, 'the status node must be created in the panel');
    const end = SRC.indexOf(endMarker, start);
    assert.ok(end > start, 'the status node must be seeded with idle copy');
    return SRC.slice(start, end + endMarker.length);
}

test('find result count is a polite atomic status region', () => {
    const setup = statusSetup();
    assert.match(setup, /status\.setAttribute\('role', 'status'\)/, 'dynamic count needs a status role');
    assert.match(setup, /status\.setAttribute\('aria-live', 'polite'\)/, 'count is announced politely');
    assert.match(setup, /status\.setAttribute\('aria-atomic', 'true'\)/, 'whole count line is announced atomically');
});

test('the dynamic count is written through a guarded setter', () => {
    assert.ok(SRC.includes('function setStatus(message) {'), 'guarded status setter must exist');
    assert.ok(
        SRC.includes('if (status.textContent !== text) status.textContent = text;'),
        'identical repaints must not re-announce stale text',
    );
    assert.ok(SRC.includes('setStatus(count'), 'match count is written through the guarded setter');
    assert.ok(SRC.includes('? `${count} match'), 'live match count copy is preserved');
    assert.ok(!SRC.includes('status.textContent = count'), 'no unguarded direct count write remains');
});

test('no-results copy is still written into the announced region', () => {
    const setup = statusSetup();
    assert.match(setup, /aria-live/, 'the region survives the copy change');
    assert.match(SRC, /: 'No matches found\.'/, 'no-results message is still written as text');
});
