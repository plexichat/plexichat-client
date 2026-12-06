import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// voice.js and modules/servers/parts/server-membership.js reach the profile
// viewer through a bare global guarded by `typeof showUserProfile ===
// 'function'`. That guard silently does nothing when the friends module never
// assigns the global, so "View Profile" in the voice participant menu was a
// no-op and the server profile action always fell back to its error toast.
// friends/index.js touches `document` at import time, so the happy-dom
// globals must exist first (same pattern as blocked-dm-filter).
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Stub the browser/app globals the friends import path reads.
window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => {};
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
globalThis.PlexiAPI = {};

const friends = await import('../../src/js/friends/index.js');

test('friends/index.js exposes window.showUserProfile to the classic call sites', () => {
    assert.equal(
        typeof window.showUserProfile,
        'function',
        'voice.js and server-membership.js call the bare showUserProfile global',
    );
    // The bridge must delegate to the imported implementation, not itself.
    assert.equal(window.showUserProfile, friends.showUserProfile);
});
