import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// M4: blocked users with open DM conversations must not appear in the DM
// sidebar list. friends/index.js touches `document` at import time, so the
// happy-dom globals must exist first (same pattern as websocket-dedup.dom).
register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
// renderFriendsList() coalesces rebuilds into one per frame; run the callback
// synchronously so these assertions still inspect a fully rendered sidebar.
// The helper clears its frame handle *inside* the callback, so the stub returns
// null to leave that handle clear for the next render (a real browser's frame
// runs after the handle is stored).
globalThis.requestAnimationFrame = (callback) => { callback(); return null; };

// Stub the browser/app globals the friends render path reads.
window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => {};
window.getCachedRelationships = async () => [];
globalThis.getCachedRelationships = async () => {};
globalThis.cacheRelationships = async () => {};
globalThis.getAvatarColor = () => '#000';
globalThis.getAvatarInitials = (n) => String(n).charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.loadUserInfo = () => {};
globalThis.AppState = {
    relationships: [],
    dmChannels: [],
    currentUser: { id: '1', username: 'me' },
    currentServer: null,
    currentChannel: null,
};
globalThis.PlexiAPI = {
    getRelationships: async () => [],
    getDMChannels: async () => [],
};

const { renderFriendsList, getBlockedUserIds } = await import(
    '../../src/js/friends/index.js'
);

function setup(relationships, dmChannels) {
    document.body.innerHTML = '<div id="channel-list"></div>';
    globalThis.AppState.relationships = relationships;
    globalThis.AppState.dmChannels = dmChannels;
    renderFriendsList();
    return document.getElementById('channel-list');
}

// Group rendered items by their sidebar section header.
function sectionsOf(list) {
    const sections = {};
    let current = null;
    for (const child of list.children) {
        if (child.className.includes('channel-category')) {
            current = child.textContent.trim().split(' — ')[0];
            sections[current] = [];
        } else if (current) {
            sections[current].push(
                child.querySelector('.friend-name')?.textContent ?? child.className,
            );
        }
    }
    return sections;
}

test('a blocked id with an open DM is filtered from Direct Messages', () => {
    const list = setup(
        [
            { user_id: '9', username: 'friend9', status: 'friend' },
            { user_id: '7', username: 'blocked7', status: 'blocked' },
        ],
        [
            { id: 'dm-1', recipient: { id: '7', username: 'blocked7' } },
            { id: 'dm-2', recipient: { id: '9', username: 'friend9' } },
        ],
    );
    const sections = sectionsOf(list);
    const dms = sections['Direct Messages'] ?? [];
    assert.ok(
        !dms.some((n) => n.includes('blocked7')),
        `blocked user must not render in DMs, got: ${JSON.stringify(dms)}`,
    );
    assert.ok(
        dms.some((n) => n.includes('friend9')),
        `unblocked friend must still render, got: ${JSON.stringify(dms)}`,
    );
});

test('unrelated DM-only strangers still render (no over-filtering)', () => {
    const list = setup(
        [{ user_id: '9', username: 'friend9', status: 'friend' }],
        [{ id: 'dm-9', recipient: { id: '42', username: 'stranger42' } }],
    );
    const dms = sectionsOf(list)['Direct Messages'] ?? [];
    assert.ok(
        dms.some((n) => n.includes('stranger42')),
        `non-blocked DM stranger must render, got: ${JSON.stringify(dms)}`,
    );
});

test('stale duplicate friend row for a blocked id stays out of DMs', () => {
    const list = setup(
        [
            { user_id: '7', username: 'blocked7', status: 'friend' },
            { user_id: '7', username: 'blocked7', status: 'blocked' },
        ],
        [{ id: 'dm-1', recipient: { id: '7', username: 'blocked7' } }],
    );
    const dms = sectionsOf(list)['Direct Messages'] ?? [];
    assert.ok(
        !dms.some((n) => n.includes('blocked7')),
        `blocked id must not leak via stale friend row, got: ${JSON.stringify(dms)}`,
    );
});

test('getBlockedUserIds derives the blocked set from relationships', () => {
    assert.deepEqual(
        [
            ...getBlockedUserIds([
                { user_id: 7, status: 'blocked' },
                { user_id: '9', status: 'friend' },
                { user_id: '10', status: 'pending_incoming' },
                { user_id: '11', status: 'pending_outgoing' },
            ]),
        ].sort(),
        ['7'],
    );
    assert.deepEqual([...getBlockedUserIds([])], []);
    assert.deepEqual([...getBlockedUserIds(undefined)], []);
    assert.deepEqual([...getBlockedUserIds(null)], []);
});
