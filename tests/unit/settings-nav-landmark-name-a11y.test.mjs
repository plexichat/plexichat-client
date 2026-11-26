/**
 * The settings sidebar is a <nav> landmark. Without an accessible name,
 * assistive tech announces only "navigation" with no way to tell it apart
 * from the other nav landmarks on the page. Scalar attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const html = readFileSync(path.join(ROOT, 'src/settings.html'), 'utf8');

function settingsNavTag() {
    const tags = html.match(/<nav\b[^>]*>/gi) || [];
    const matches = tags.filter((tag) => /class=["'][^"']*\bsettings-nav\b/.test(tag));
    assert.equal(matches.length, 1, 'exactly one settings nav landmark is present');
    return matches[0];
}

test('settings navigation landmark exposes a non-empty accessible name', () => {
    const tag = settingsNavTag();
    const label = tag.match(/\baria-label=["']([^"']*)["']/i);
    assert.ok(label, 'settings nav landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /settings/i, 'accessible name identifies the settings navigation');
});

test('settings nav name is self-contained, not a dangling aria-labelledby', () => {
    const tag = settingsNavTag();
    assert.equal(/\baria-labelledby\b/i.test(tag), false,
        'accessible name is provided by aria-label directly');
});
