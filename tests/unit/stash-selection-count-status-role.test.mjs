// Accessibility regression (WCAG 4.1.3 Status Messages): the "N selected"
// counters in the PlexiStash selection bar and the PlexiSuite bulk-action bar
// were plain <strong> nodes whose text changed silently. Sighted users saw the
// count update; screen-reader users got no role and no live region, so the
// selection state was never announced. Assertions are scalar source/attribute
// checks -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const STASH_SRC = new URL('../../src/js/suite/apps/plexistash/stash-home.js', import.meta.url);
const BULK_SRC = new URL('../../src/js/suite/launcher/bulk-actions.js', import.meta.url);
const HOME_SRC = new URL('../../src/js/suite/launcher/home-view.js', import.meta.url);

function block(src, startNeedle, endNeedle) {
    const start = src.indexOf(startNeedle);
    assert.ok(start >= 0, `missing start anchor: ${startNeedle}`);
    const end = src.indexOf(endNeedle, start);
    assert.ok(end >= 0, `missing end anchor: ${endNeedle}`);
    return src.slice(start, end);
}

test('PlexiStash "N selected" counter is an announced status', () => {
    const b = block(readFileSync(STASH_SRC, 'utf8'),
        'const selectionText = document.createElement', 'selectionText.textContent');
    assert.match(b, /setAttribute\(\s*['"]role['"]\s*,\s*['"]status['"]\s*\)/);
    assert.match(b, /setAttribute\(\s*['"]aria-live['"]\s*,\s*['"]polite['"]\s*\)/);
});

test('PlexiSuite bulk "N selected" counter is an announced status', () => {
    const b = block(readFileSync(BULK_SRC, 'utf8'),
        'text.className = \'plexisuite-bulk-count\'', 'text.textContent');
    assert.match(b, /setAttribute\(\s*['"]role['"]\s*,\s*['"]status['"]\s*\)/);
    assert.match(b, /setAttribute\(\s*['"]aria-live['"]\s*,\s*['"]polite['"]\s*\)/);
});

test('retained selection count text stays synced on the update path', () => {
    const src = readFileSync(HOME_SRC, 'utf8');
    assert.ok(src.includes('[data-stash-selection-text]'), 'update path must find the retained counter');
    assert.ok(src.includes('text.textContent = `${count} selected`'), 'update path must resync count text');
});
