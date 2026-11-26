/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the PlexiStash file preview
 * viewer renders a <header class="plexistash-viewer-head"> landmark with no
 * accessible name, so assistive-tech landmark lists announce only "banner".
 * Scalar/attribute source assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(path.join(ROOT, 'src/js/suite/apps/plexistash/viewer.js'), 'utf8');

function viewerHeaderBlock() {
    const start = SRC.indexOf("const header = document.createElement('header')");
    assert.ok(start >= 0, 'PlexiStash viewer must create a header element');
    const classIndex = SRC.indexOf("header.className = 'plexistash-viewer-head'", start);
    assert.ok(classIndex >= 0, 'header must keep its plexistash-viewer-head class');
    const end = SRC.indexOf('const appIcon', classIndex);
    assert.ok(end > classIndex, 'header setup block must be bounded');
    return SRC.slice(start, end);
}

test('PlexiStash viewer header landmark exposes a non-empty accessible name', () => {
    const block = viewerHeaderBlock();
    const label = block.match(/header\.setAttribute\(\s*['"]aria-label['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);
    assert.ok(label, 'viewer header landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /preview/i, 'accessible name identifies the file preview');
});

test('viewer header name is self-contained, not a dangling aria-labelledby', () => {
    const block = viewerHeaderBlock();
    assert.equal(/header\.setAttribute\(\s*['"]aria-labelledby['"]/.test(block), false,
        'accessible name is provided by aria-label directly');
});
