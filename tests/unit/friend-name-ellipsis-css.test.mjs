/**
 * Friends/DM list row overflow guard for long usernames.
 *
 * `.friend-item` is a flex row (avatar / info / Message button) and
 * `.friend-info` already has `min-width: 0`. But `.friend-name` is itself a
 * flex container with no overflow guard: a long, unbroken username becomes an
 * anonymous flex item whose automatic minimum size is its min-content width,
 * so it spills out of the info column and over the Message button instead of
 * truncating. Every other list label in the client (channel, category,
 * member, friend-invite) already carries the ellipsis pattern; the friends
 * row was the missing one.
 *
 * Fix: give `.friend-name` the standard `min-width: 0` + nowrap + hidden +
 * ellipsis guard. Normal-length names render unchanged; only text too long to
 * fit is clipped. The row, the info column and the Message button layout are
 * deliberately left untouched.
 *
 * Reads the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const FRIENDS_CSS = fileURLToPath(new URL('../../src/css/features/friends.css', import.meta.url));
const css = fs.readFileSync(FRIENDS_CSS, 'utf8');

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

test('friend name is shrinkable so a long username cannot spill over the DM button', () => {
    const block = blockFor('.friend-name');
    assert.match(block, /min-width:\s*0\b/,
        'min-width: 0 lets the flex container shrink below its min-content width');
});

test('friend name clips a long username with an ellipsis', () => {
    const block = blockFor('.friend-name');
    assert.match(block, /white-space:\s*nowrap\b/);
    assert.match(block, /overflow:\s*hidden\b/);
    assert.match(block, /text-overflow:\s*ellipsis\b/);
});

test('the row, info column and message-button layout are untouched', () => {
    const row = blockFor('.friend-item');
    assert.match(row, /display:\s*flex\b/);
    assert.match(row, /align-items:\s*center\b/);
    const info = blockFor('.friend-info');
    assert.match(info, /min-width:\s*0\b/);
    const name = blockFor('.friend-name');
    assert.match(name, /display:\s*flex\b/);
    assert.match(name, /align-items:\s*center\b/);
    assert.match(name, /gap:\s*var\(--space-2xs\)\s*;/,
        'row gap must reuse the existing --space-2xs (6px) token');
    const buttons = blockFor('.friend-buttons,\n.friend-actions');
    assert.match(buttons, /display:\s*flex\b/);
});

test('friend-name gap reuses the existing 6px spacing token', () => {
    const vars = fs.readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
    assert.match(vars, /--space-2xs:\s*6px\s*;/,
        '--space-2xs must remain the existing 6px spacing token');
    const name = blockFor('.friend-name');
    assert.match(name, /gap:\s*var\(--space-2xs\)\s*;/,
        'the 6px gap must come from the --space-2xs token so layout is unchanged');
    assert.doesNotMatch(name, /gap:\s*6px\b/,
        'no hard-coded 6px gap literal should remain in .friend-name');
});
