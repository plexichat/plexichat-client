import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// F3 caller-level regression: loadRelationships() must snapshot the pre-fetch
// list. It used to alias AppState.relationships, and because
// mergeRelationshipSnapshot() detects WebSocket-touched entries by OBJECT
// IDENTITY, a gateway RELATIONSHIP_ADD that landed during the awaited HTTP
// fetch was already part of the "before" list by merge time -- so the stale
// snapshot clobbered it and the friend request vanished until reload. The
// helper's own unit suite only ever passed it separate arrays, so it never
// reproduced the aliased inputs the real caller produced.
//
// friends/index.js touches `document` at import time, so the happy-dom
// globals must exist first (same harness as friends-profile-bridge.test.mjs).
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
// loadRelationships() defers its sidebar refresh to the next frame; run the
// callback synchronously so the render path stays exercised in this harness.
// Return null so the helper's frame handle stays clear after the callback.
globalThis.requestAnimationFrame = (callback) => { callback(); return null; };

window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => {};
window.renderFriendsList = () => {};
window.getCachedRelationships = async () => [];
globalThis.getCachedRelationships = async () => [];
globalThis.cacheRelationships = async () => {};
globalThis.getAvatarColor = () => '#000';
globalThis.getAvatarInitials = (n) => String(n).charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.AppState = {
    relationships: [],
    dmChannels: [],
    currentUser: { id: '1', username: 'me' },
    currentServer: null,
    currentChannel: null,
};

function rel(userId, status = 'friend', extra = {}) {
    return Object.assign({ user_id: String(userId), status }, extra);
}

const friends = await import('../../src/js/friends/index.js');

test('a relationship added over the wire mid-fetch survives the stale snapshot', async () => {
    const wsAdded = rel(9, 'pending_incoming');

    globalThis.AppState.relationships = [rel(1)];
    globalThis.PlexiAPI = {
        getRelationships: async () => {
            // Gateway RELATIONSHIP_ADD lands while the HTTP fetch is in
            // flight and mutates the live list in place, exactly as
            // handleRelationshipAdd() does (push for a new relationship).
            globalThis.AppState.relationships.push(wsAdded);
            // The HTTP snapshot was taken before that event.
            return [rel(1)];
        },
    };

    await friends.loadRelationships();

    const ids = globalThis.AppState.relationships.map((r) => String(r.user_id));
    assert.ok(
        ids.includes('9'),
        `the WS-added relationship must survive the fetch, got [${ids}]`,
    );
});
