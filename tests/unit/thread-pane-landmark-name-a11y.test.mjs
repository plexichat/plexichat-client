/**
 * The threads pane is an <aside> complementary landmark rendered alongside the
 * app's other named sidebars (Servers, Channels, Artifacts, Members). Without an
 * accessible name, assistive tech announces only "complementary", with no way
 * to distinguish it in the landmark list. Scalar/attribute source assertions
 * only -- no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(path.join(ROOT, 'src/js/features/thread.js'), 'utf8');

function paneBlock() {
    const m = SRC.match(/let pane\s*=\s*document\.getElementById\(['"]threads-pane['"]\)[\s\S]{0,800}?pane\.innerHTML\s*=/);
    assert.ok(m, 'threads pane creation block is present');
    return m[0];
}

test('threads pane landmark exposes a non-empty accessible name', () => {
    const block = paneBlock();
    const label = block.match(/pane\.setAttribute\(\s*['"]aria-label['"]\s*,\s*['"]([^'"]+)['"]\s*\)/);
    assert.ok(label, 'threads pane landmark has an aria-label');
    assert.ok(label[1].trim().length > 0, 'aria-label is non-empty');
    assert.match(label[1], /threads/i, 'accessible name identifies the threads pane');
});

test('threads pane name is self-contained, not a dangling aria-labelledby', () => {
    const block = paneBlock();
    assert.equal(/pane\.setAttribute\(\s*['"]aria-labelledby['"]/.test(block), false,
        'accessible name is provided by aria-label directly');
});
