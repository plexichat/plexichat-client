import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const liveUpdate = fs.readFileSync(
    new URL('../../src/js/live-update.js', import.meta.url),
    'utf8',
);

// F6: the server USER_UPDATE payload carries the avatar as `avatar_url`
// (same vocabulary as every REST schema and the relationships listing).
// handleUserUpdate previously copied `user.avatar` — always undefined — so
// avatar changes never propagated to cached relationship entries until a
// full refetch, leaving the blocked/friends lists on stale avatars.

test('handleUserUpdate reads avatar_url from the server payload', () => {
    assert.match(
        liveUpdate,
        /var avatarUrl = user\.avatar_url !== undefined \? user\.avatar_url : user\.avatar;/,
    );
});

test('relationship entries are refreshed with avatar_url, not the dead avatar key', () => {
    assert.match(liveUpdate, /if \(avatarUrl !== undefined\) rel\.avatar_url = avatarUrl;/);
    assert.doesNotMatch(liveUpdate, /rel\.avatar = user\.avatar/);
});