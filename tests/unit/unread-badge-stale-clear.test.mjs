// Regression: a badge must disappear as soon as the channel is read.
//
// "Mark as Read" (src/js/channels.js) and "Mark as Unread" with a zero count
// DELETE the channel id from AppState.unreadCounts instead of storing 0.
// updateUnreadUI() only walked the keys still present in that map, so a deleted
// key meant the rendered badge was never visited and stayed on screen until a
// full channel-list re-render. Assert only scalar/boolean facts about the DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.AppState = {
    unreadCounts: {},
    channels: {},
    servers: [],
    currentServer: null,
    currentUser: null,
    lastRead: {},
};

const { updateUnreadUI } = await import(
    '../../src/js/modules/servers/parts/server-unread-create.js'
);

function addChannel(id, badgeText) {
    const item = document.createElement('div');
    item.className = 'channel-item';
    item.setAttribute('data-channel-id', id);
    if (badgeText !== null) {
        const badge = document.createElement('span');
        badge.className = 'unread-count-badge';
        badge.textContent = badgeText;
        item.appendChild(badge);
    }
    document.body.appendChild(item);
    return item;
}

function reset() {
    document.body.innerHTML = '';
    AppState.unreadCounts = {};
    AppState.channels = {};
    AppState.servers = [];
}

test('deleting the unread key clears the rendered badge immediately', () => {
    reset();
    const item = addChannel('c1', '3');
    // The read ack deleted AppState.unreadCounts['c1'] entirely.
    assert.equal(item.querySelector('.unread-count-badge') !== null, true, 'badge present before refresh');

    updateUnreadUI();

    assert.equal(item.querySelector('.unread-count-badge') === null, true,
        'stale badge must be removed when the unread key is deleted');
});

test('a channel with no badge is left alone when its key is absent', () => {
    reset();
    const item = addChannel('c2', null);
    updateUnreadUI();
    assert.equal(item.querySelector('.unread-count-badge') === null, true);
});

test('a surviving non-zero count still updates its badge text', () => {
    reset();
    const item = addChannel('c3', '1');
    AppState.unreadCounts = { c3: 4 };
    updateUnreadUI();
    const badge = item.querySelector('.unread-count-badge');
    assert.equal(badge !== null, true, 'badge is kept for a channel that is still unread');
    assert.equal(badge.textContent === '4', true, 'badge shows the fresh count');
});

test('account-switch reconciliation resets the badge backing state', () => {
    // reconcileUserScopedCache is the same reconciliation point at which the
    // four owner-scoped seams observe an account switch (notification feed,
    // thread cache, ratchet cache, stash thumbnails). Verify statically that
    // it clears the state the badge sweep reads, so a new account cannot see
    // the previous account's badges and the sweep above removes stale DOM.
    const src = fs.readFileSync(
        new URL('../../src/js/app/lifecycle.js', import.meta.url), 'utf8',
    );
    assert.equal(src.includes('syncNotificationFeedOwner'), true, 'seam 1 present');
    assert.equal(src.includes('syncThreadCacheOwner'), true, 'seam 2 present');
    assert.equal(src.includes('syncRatchetCacheOwner'), true, 'seam 3 present');
    assert.equal(src.includes('syncStashThumbnailOwner'), true, 'seam 4 present');
    assert.equal(src.includes('state.unreadCounts = {}'), true,
        'the badge backing state resets on account switch');
});
