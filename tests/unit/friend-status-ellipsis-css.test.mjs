/**
 * DM-list row overflow guard for the friend status line.
 *
 * `.friend-item` is a flex row (40px avatar / info column / Message button)
 * inside the 240px channel sidebar, so `.friend-info` is roughly 100px wide.
 * `.friend-status` renders an arbitrary, user-authored custom status
 * (`formatStatusText`) with no overflow guard: a long status wraps the row to
 * several lines and an unbroken one spills past the Message button, so DM
 * rows change height with status length. `.friend-name` already carries the
 * single-line ellipsis pattern; the status line was the missing sibling.
 *
 * Fix: give `.friend-status` the same `min-width: 0` + nowrap + hidden +
 * ellipsis guard. Normal-length statuses render unchanged; only text too long
 * for the column is clipped. Ink, type scale and row layout are untouched.
 *
 * Reads the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const FRIENDS_CSS = fileURLToPath(new URL('../../src/css/features/friends.css', import.meta.url));
const FRIENDS_JS = fileURLToPath(new URL('../../src/js/friends/lists/friends.js', import.meta.url));
const css = fs.readFileSync(FRIENDS_CSS, 'utf8');
const friendsJs = fs.readFileSync(FRIENDS_JS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('the DM row renders an arbitrary custom status into .friend-status', () => {
    assert.match(friendsJs, /<span class="friend-status">\$\{safeHtmlText\(statusText\)\}<\/span>/,
        'status text is user-authored and interpolated into the status span');
});

test('friend status is shrinkable so a long status cannot widen the row', () => {
    const block = blockFor('.friend-status');
    assert.match(block, /min-width:\s*0\b/,
        'min-width: 0 lets the flex item shrink below its min-content width');
});

test('friend status clips a long status with an ellipsis', () => {
    const block = blockFor('.friend-status');
    assert.match(block, /white-space:\s*nowrap\b/);
    assert.match(block, /overflow:\s*hidden\b/);
    assert.match(block, /text-overflow:\s*ellipsis\b/);
});

test('friend status keeps its existing ink and type scale', () => {
    const block = blockFor('.friend-status');
    assert.match(block, /font-size:\s*var\(--text-xs\)\s*;/);
    assert.match(block, /color:\s*var\(--text-muted\)\s*;/);
});

test('the row and info column layout are untouched', () => {
    const row = blockFor('.friend-item');
    assert.match(row, /display:\s*flex\b/);
    assert.match(row, /align-items:\s*center\b/);
    const info = blockFor('.friend-info');
    assert.match(info, /min-width:\s*0\b/);
    assert.match(info, /flex-direction:\s*column\b/);
});
