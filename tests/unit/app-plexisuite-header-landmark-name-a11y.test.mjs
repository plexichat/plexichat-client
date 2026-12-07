/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiSuite launcher
 * surface in app.html renders a <header> landmark, mirrored by suite.html
 * where the same header already carries aria-label="PlexiSuite launcher".
 * The app.html copy had no accessible name, so screen-reader landmark lists
 * announced an anonymous header beside the page's other named landmarks.
 * Scalar/attribute source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const html = readFileSync(path.join(ROOT, 'src/app.html'), 'utf8');

function launcherHeaderTag() {
    const tags = html.match(/<header\b[^>]*>/gi) || [];
    const matches = tags.filter((tag) => /class=["'][^"']*\bplexisuite-header\b/.test(tag));
    assert.equal(matches.length, 1, 'exactly one PlexiSuite launcher header landmark is present');
    return matches[0];
}

test('PlexiSuite launcher header exposes a non-empty accessible name', () => {
    const tag = launcherHeaderTag();
    const label = tag.match(/\baria-label=["']([^"']*)["']/i);
    assert.ok(label, 'launcher header landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /plexisuite/i, 'accessible name identifies the PlexiSuite launcher');
});

test('launcher header name is self-contained, not a dangling aria-labelledby', () => {
    const tag = launcherHeaderTag();
    assert.equal(/\baria-labelledby\b/i.test(tag), false,
        'accessible name is provided by aria-label directly');
});
