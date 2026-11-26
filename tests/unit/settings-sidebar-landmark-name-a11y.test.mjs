/**
 * The settings page exposes a complementary landmark (`.settings-sidebar`)
 * beside the already-named `.settings-nav`. With no accessible name, assistive
 * tech announces only "complementary", indistinguishable from the app's other
 * named sidebars (Servers, Channels, Artifacts, Members). The sibling <nav> is
 * already named; this checks the sidebar landmark region itself.
 * Scalar/attribute source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HTML = readFileSync(path.join(ROOT, 'src/settings.html'), 'utf8');

function sidebarTag() {
    const tags = HTML.match(/<aside\b[^>]*>/gi) || [];
    const matches = tags.filter((tag) => /class=["'][^"']*\bsettings-sidebar\b/.test(tag));
    assert.equal(matches.length, 1, 'exactly one settings sidebar landmark is present');
    return matches[0];
}

test('settings sidebar landmark exposes a non-empty accessible name', () => {
    const tag = sidebarTag();
    const label = tag.match(/\baria-label=["']([^"']*)["']/i);
    assert.ok(label, 'sidebar landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /settings/i, 'accessible name identifies the settings sidebar');
});

test('settings sidebar landmark name is self-contained, not a dangling aria-labelledby', () => {
    const tag = sidebarTag();
    assert.equal(/\baria-labelledby\b/i.test(tag), false,
        'accessible name is provided by aria-label directly');
});
