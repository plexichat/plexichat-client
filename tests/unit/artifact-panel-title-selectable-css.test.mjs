/**
 * The shared Artifact panel header used to carry `user-select:none` on the
 * whole flex row, so the visible title (`.artifact-panel-title`, the dialog's
 * aria-labelledby heading) could not be selected or copied. Suppression now
 * lives on the decorative `.artifact-panel-drag-handle`, and the title
 * explicitly opts back into selectable text.
 *
 * Scalar/string assertions only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const JS = fileURLToPath(new URL('../../src/js/artifact-panel.js', import.meta.url));
const src = fs.readFileSync(JS, 'utf8');

/** Declaration block for an exact injected-CSS selector. */
function blockFor(selector) {
    const startMarker = `"${selector}{" +`;
    const start = src.indexOf(startMarker);
    assert.notEqual(start, -1, `missing injected CSS rule: ${selector}`);
    const end = src.indexOf('"}" +', start + startMarker.length);
    assert.notEqual(end, -1, `unbalanced CSS block for: ${selector}`);
    return src.slice(start, end);
}

test('artifact panel header no longer suppresses selection of its text', () => {
    const header = blockFor('.artifact-panel-header');
    assert.doesNotMatch(header, /user-select:\s*none/, 'header rule must not block text selection');
});

test('artifact panel drag handle keeps its selection suppression', () => {
    const handle = blockFor('.artifact-panel-drag-handle');
    assert.match(handle, /user-select:\s*none\s*;/, 'decorative drag handle still suppresses selection');
});

test('artifact panel title opts back into selectable text', () => {
    const title = blockFor('.artifact-panel-title');
    assert.match(title, /user-select:\s*text\s*;/, 'title caption is selectable/copyable');
});

test('live markup still emits the drag handle icon and the title span', () => {
    assert.ok(src.includes('class="artifact-panel-drag-handle"'), 'drag handle markup is live');
    assert.ok(src.includes('class="artifact-panel-title"'), 'title span markup is live');
    assert.ok(src.includes('<i class="ph '), 'decorative drag icon is live');
});
