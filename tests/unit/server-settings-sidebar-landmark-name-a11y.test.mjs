/**
 * The server-settings modal exposes a complementary landmark region beside
 * the app's other named sidebars (Servers, Channels, Artifacts, Members).
 * Without an accessible name, assistive tech announces only "complementary"
 * with no way to tell it apart from those siblings. The sibling <nav> is
 * already named; this checks the sidebar landmark region itself.
 * Scalar/attribute source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(path.join(ROOT, 'src/js/modules/servers/parts/server-settings-ui.js'), 'utf8');

function sidebarTag() {
    const tags = SRC.match(/<aside\b[^>]*>/gi) || [];
    const matches = tags.filter((tag) => /class=["'][^"']*\bserver-settings-sidebar\b/.test(tag));
    assert.equal(matches.length, 1, 'exactly one server settings sidebar landmark is present');
    return matches[0];
}

test('server settings sidebar landmark exposes a non-empty accessible name', () => {
    const tag = sidebarTag();
    const label = tag.match(/\baria-label=["']([^"']*)["']/i);
    assert.ok(label, 'sidebar landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /settings/i, 'accessible name identifies the server settings sidebar');
});

test('server settings sidebar name is self-contained, not a dangling aria-labelledby', () => {
    const tag = sidebarTag();
    assert.equal(/\baria-labelledby\b/i.test(tag), false,
        'accessible name is provided by aria-label directly');
});
