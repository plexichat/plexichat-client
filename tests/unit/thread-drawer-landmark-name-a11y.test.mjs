/**
 * Accessibility regression (WCAG 1.3.1 / 2.4.6): the thread detail drawer is
 * an <aside> complementary landmark rendered alongside the app's other named
 * sidebars (Servers, Channels, Artifacts, Members, Threads). The drawer had no
 * accessible name, so screen-reader landmark lists announced only
 * "complementary" with no way to distinguish it. Scalar/attribute source
 * assertions only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(path.join(ROOT, 'src/js/features/thread.js'), 'utf8');

function drawerBlock() {
    const m = SRC.match(/\bdrawer\s*=\s*document\.createElement\(['"]aside['"]\)[\s\S]{0,400}?drawer\.innerHTML\s*=/);
    assert.ok(m, 'thread drawer creation block is present');
    return m[0];
}

test('thread drawer landmark exposes a non-empty accessible name', () => {
    const block = drawerBlock();
    const label = block.match(/\bdrawer\.setAttribute\(\s*['"]aria-label['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);
    assert.ok(label, 'thread drawer landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /thread/i, 'accessible name identifies the thread drawer');
});

test('thread drawer name is self-contained, not a dangling aria-labelledby', () => {
    const block = drawerBlock();
    assert.equal(/\bdrawer\.setAttribute\(\s*['"]aria-labelledby['"]/.test(block), false,
        'accessible name is provided by aria-label directly');
});
