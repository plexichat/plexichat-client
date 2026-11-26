/**
 * WCAG 1.4.10 reflow guard for PlexiStash upload queue filenames.
 *
 * `addQueueRow(file.name, file.size)` (upload.js) and `createUploadTaskRow()`
 * (upload-queue.js) both write the user's File.name verbatim into a
 * `.plexistash-upload-name` span. That span sits in the second track of
 * `.plexistash-upload-row`'s `18px 1fr auto auto` grid. `1fr` is
 * `minmax(auto, 1fr)`, so the track's minimum is the filename's min-content
 * width: a long unbroken name (a pasted token or a hashed asset filename)
 * could not shrink, widened the queue row past a 320px viewport, and pushed
 * the status / Pause / Retry controls out of view behind a horizontal scroll
 * or a clipped ancestor. The name span had no CSS rule at all.
 *
 * Fix: give the span `min-width: 0` plus the existing single-line ellipsis so
 * it shrinks inside its track. The grid row, its tokens and the short-name
 * layout are untouched. Read the source directly -- string/scalar assertions
 * only, no happy-dom DOM construction or deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/suite/plexistash.css');
const upload = read('../../src/js/suite/apps/plexistash/upload.js');
const queue = read('../../src/js/suite/apps/plexistash/upload-queue.js');
const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return plain.slice(open + 1, close);
}

const row = blockFor('.plexistash-upload-row');
const name = blockFor('.plexistash-upload-name');

test('PlexiStash renders user-supplied filenames in the upload queue row', () => {
    assert.match(upload, /copy\.textContent = String\(filename \|\| 'file'\)/,
        'upload.js renders the picked file name into .plexistash-upload-name');
    assert.match(queue, /name\.textContent = task\.name/,
        'upload-queue.js renders the task name into .plexistash-upload-name');
    assert.match(row, /display:\s*grid\s*;/, 'the queue row keeps its grid layout');
    assert.match(row, /grid-template-columns:\s*18px\s+1fr\s+auto\s+auto\s*;/,
        'the filename occupies a 1fr track');
});

test('the 1fr track cannot shrink below an unbreakable filename on its own', () => {
    assert.match(row, /\b1fr\b/);
    // 1fr == minmax(auto, 1fr): a min-content filename sets the track minimum.
    // The fix therefore belongs on the item, not by changing the row tokens.
    assert.doesNotMatch(row, /minmax\(\s*0\s*,\s*1fr\s*\)/,
        'the row track definition is intentionally left unchanged by this fix');
});

test('the filename cell can shrink and ellipsize instead of widening the row', () => {
    assert.match(name, /min-width:\s*0\s*;/,
        'the grid item must shrink below its min-content width');
    assert.match(name, /overflow:\s*hidden\s*;/, 'clip the overlong glyphs');
    assert.match(name, /text-overflow:\s*ellipsis\s*;/, 'mark the clipped tail');
    assert.match(name, /white-space:\s*nowrap\s*;/, 'keep the one-line queue row');
});

test('the fix is geometry-only and keeps the existing row tokens', () => {
    assert.doesNotMatch(name, /width:\s*\d+px/, 'no new magic pixel width on the name');
    assert.match(row, /align-items:\s*center\s*;/, 'row alignment is unchanged');
    assert.match(row, /gap:\s*6px\s*;/, 'row spacing is unchanged');
});
