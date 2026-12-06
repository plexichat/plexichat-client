/**
 * Invite-friends list overflow guard for long usernames.
 *
 * `loadFriendsForInvite` renders each user-supplied `friend.username` into an
 * unclassed-display flex row:
 *   <div class="friend-invite-item">
 *     <div class="friend-invite-avatar"></div>
 *     <span class="friend-invite-name">${displayName}</span>
 *     <button class="invite-friend-btn">Invite</button>
 *   </div>
 * `.friend-invite-name` is a flex child with `flex: 1` but the default
 * `min-width: auto`, so its automatic minimum size is its min-content width --
 * the full, unbroken username. A long username (usernames have no spaces) then
 * refuses to shrink and pushes the sibling "Invite" button off-screen instead
 * of truncating.
 *
 * Fix: let the flex child shrink with `min-width: 0` and give the name the
 * standard ellipsis pattern (nowrap + overflow:hidden + text-overflow:ellipsis).
 * This only affects text too long to fit; normal-length names render unchanged.
 *
 * Read the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CHANNELS_CSS = fileURLToPath(new URL('../../src/css/features/channels.css', import.meta.url));
const css = fs.readFileSync(CHANNELS_CSS, 'utf8');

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

test('friend invite name is shrinkable so a long username cannot push the invite button off-screen', () => {
    const block = blockFor('.friend-invite-name');
    assert.match(block, /flex:\s*1\b/, 'name must still flex to fill the row');
    assert.match(block, /min-width:\s*0\b/,
        'min-width: 0 lets the flex child shrink below its nowrap min-content width');
});

test('friend invite name clips a long username with an ellipsis', () => {
    const block = blockFor('.friend-invite-name');
    assert.match(block, /white-space:\s*nowrap\b/);
    assert.match(block, /overflow:\s*hidden\b/);
    assert.match(block, /text-overflow:\s*ellipsis\b/);
});

test('the invite button sibling and flex row layout are untouched', () => {
    const row = blockFor('.friend-invite-item');
    assert.match(row, /display:\s*flex\b/);
    assert.doesNotMatch(row, /min-width:\s*0\b/);
    assert.doesNotMatch(css, /\.invite-friend-btn[^{}]*\{[^}]*text-overflow/);
});
