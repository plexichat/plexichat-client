/**
 * A11y regression: two user-facing PlexiStash links open their destination in
 * a new tab but exposed only the URL as their accessible name. Both are built
 * dynamically, so the earlier markup-scoped new-tab scan never saw them.
 * Scalar string/attribute checks only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(join(ROOT, rel), 'utf8');

const NEW_TAB_LINKS = [
  ['src/js/suite/apps/plexistash/viewer.js',
    "anchor.setAttribute('aria-label', `${href} (opens in a new tab)`);",
    'viewer link-node link'],
  ['src/js/suite/apps/plexistash/workspace.js',
    "linkEl.setAttribute('aria-label', `${url || 'No URL'} (opens in a new tab)`);",
    'workspace link-metadata link'],
];

test('each new-tab PlexiStash link names the new-tab action exactly once', () => {
  for (const [file, needle, label] of NEW_TAB_LINKS) {
    const src = read(file);
    assert.equal(src.split(needle).length - 1, 1,
      `${file}: ${label} must carry exactly one new-tab accessible name`);
  }
});

test('new-tab PlexiStash links keep opener protection', () => {
  for (const [file] of NEW_TAB_LINKS) {
    assert.match(read(file), /noopener noreferrer/,
      `${file}: opener protection must remain on the new-tab link`);
  }
});
