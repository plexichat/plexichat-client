// Regression: the notification badge is server-authoritative. loadNotifications()
// prefers the feed's `total_unread` over counting the locally cached page, but
// addNotification() used to recount that page on every live NOTIFICATION_CREATE.
// With older unread rows beyond the 50-row fetch / 100-row cache, one live
// mention dropped the badge from the true total to the page-local count.
//
// All assertions are scalar/boolean facts — no happy-dom DOM deep diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.Notification = class {};
globalThis.AppState = {
    unreadCounts: {},
    channels: {},
    servers: [],
    currentUser: { id: '1' },
    currentChannel: null,
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '';
globalThis.updateTotalUnreadBadge = () => {};
globalThis.showToast = () => {};
globalThis.renderAvatar = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

function reset() {
    manager.notifications = [];
    manager.unreadCount = 0;
    manager._lastCount = 0;
    manager._loading = null;
    manager._initialized = false;
    localStorage.clear();
}

// The server has 12 unread notifications, but only ONE fits in the fetched
// page. The badge must stay at 12, not shrink to the page-local 1.
async function loadWithAuthoritativeTotal(total) {
    globalThis.PlexiAPI = {
        baseUrl: 'https://example.test',
        request: async () => ({
            notifications: [{
                id: 1,
                type: 'mention',
                title: 'older mention',
                content: '...',
                link: null,
                read: false,
                created_at: Date.now(),
            }],
            total_unread: total,
        }),
    };
    await manager.loadNotifications();
}

test('a live notification increments the authoritative total, not the cached page count', async () => {
    reset();
    await loadWithAuthoritativeTotal(12);
    assert.equal(manager.unreadCount, 12, 'load prefers total_unread over the page');

    manager.addServerNotification({
        id: 2,
        type: 'mention',
        title: 'new mention',
        content: 'hi',
        link: '/channels/1/2/3',
        created_at: Date.now() + 1000,
    });

    assert.equal(manager.unreadCount, 13, 'the live mention raises the true total by one');
    delete globalThis.PlexiAPI;
});

test('a replayed notification does not double-count', async () => {
    reset();
    await loadWithAuthoritativeTotal(12);

    // Same stable id as the row already in the page: a gateway replay, not a
    // new unread row, so the authoritative total must be untouched.
    manager.addServerNotification({ id: 1, title: 'replay', created_at: Date.now() + 1000 });

    assert.equal(manager.unreadCount, 12, 'a duplicate id is not counted twice');
    delete globalThis.PlexiAPI;
});

test('a live already-read notification leaves the total alone', async () => {
    reset();
    await loadWithAuthoritativeTotal(12);

    manager.addServerNotification({
        id: 3,
        title: 'already read',
        read: true,
        created_at: Date.now() + 1000,
    });

    assert.equal(manager.unreadCount, 12, 'a read row does not raise the badge');
    delete globalThis.PlexiAPI;
});

test('mark-read still decrements the authoritative total after a live arrival', async () => {
    reset();
    await loadWithAuthoritativeTotal(12);
    manager.addServerNotification({
        id: 4,
        type: 'mention',
        title: 'new mention',
        link: '/channels/1/2/4',
        created_at: Date.now() + 1000,
    });
    assert.equal(manager.unreadCount, 13);

    globalThis.PlexiAPI.request = async () => ({ success: true });
    await manager.markRead('srv-4');

    assert.equal(manager.unreadCount, 12, 'reading the new mention lowers the total once');
    delete globalThis.PlexiAPI;
});
