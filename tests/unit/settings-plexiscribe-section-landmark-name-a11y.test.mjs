/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiScribe settings
 * panel in settings.html is a <section> that had no accessible name. An
 * unnamed <section> is a generic container rather than a named region
 * landmark, so screen-reader landmark navigation cannot jump to the
 * PlexiScribe settings panel. Scalar / attribute source assertions only --
 * no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HTML = readFileSync(path.join(ROOT, 'src/settings.html'), 'utf8');

function targetSectionTag() {
    const m = HTML.match(/<section\b[^>]*\bid="plexiscribe-section"[^>]*>/i);
    assert.ok(m, 'PlexiScribe settings section must be present');
    return m[0];
}

test('PlexiScribe settings section keeps its settings-section class', () => {
    assert.match(targetSectionTag(), /class="[^"]*settings-section[^"]*"/);
});

test('PlexiScribe settings section exposes a non-empty accessible name', () => {
    const tag = targetSectionTag();
    const label = tag.match(/\baria-label="([^"]+)"/);
    assert.ok(label, 'PlexiScribe settings section has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /scribe/i, 'accessible name identifies the PlexiScribe settings panel');
});

test('PlexiScribe settings name is self-contained, not a dangling aria-labelledby', () => {
    assert.equal(/\baria-labelledby=/.test(targetSectionTag()), false,
        'accessible name is provided by aria-label directly');
});
