import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.Notification = class {};
globalThis.AppState = { unreadCounts: {}, currentUser: { id: '1' } };
globalThis.escapeHtml = (value) => String(value ?? '');
globalThis.formatTimestamp = () => '';
globalThis.updateTotalUnreadBadge = () => {};
globalThis.showToast = () => {};
globalThis.renderAvatar = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

function reset() {
    manager.notifications = [];
    manager.unreadCount = 0;
    manager._initialized = false;
    localStorage.clear();
}

test('server notification events are normalized and deduplicated', () => {
    reset();
    manager.addServerNotification({
        id: '9001',
        title: 'You were mentioned',
        content: 'hello',
        link: '/channels/123456789012345678/987654321098765432/111',
        created_at: 10
    });
    manager.addServerNotification({ id: '9001', title: 'updated', read: true });

    assert.equal(manager.notifications.length, 1);
    assert.equal(manager.notifications[0].id, 'srv-9001');
    assert.equal(manager.notifications[0].read, true);
    assert.equal(manager.notifications[0].channel_id, '987654321098765432');
});

test('ordinary messages do not create client-invented notifications', async () => {
    reset();
    const dispatch = await import('../../src/js/websocket-dispatch.js');
    globalThis.handleNewMessage = () => {};
    globalThis.markServerActivity = () => {};
    globalThis.AppState.currentChannel = null;
    dispatch.handleGatewayDispatch(window.WebSocketManager || {}, 'MESSAGE_CREATE', {
        id: 'message-1',
        author_id: '2',
        channel_id: '987654321098765432',
        content: 'ordinary message'
    });
    assert.equal(manager.notifications.length, 0);
});

// PlexiAPI.request resolves with {error} instead of throwing, so a mark-read
// has to inspect the result. The old code treated the await as success and its
// rollback fired only on a thrown error, which never happened: a refused call
// left the row read (badge lowered) while the server kept it unread, and a
// thrown one marked an already-read row unread and *raised* the count.
test('a refused mark-read leaves the notification unread', async () => {
    reset();
    globalThis.PlexiAPI = { request: async () => ({ error: { code: 500, message: 'boom' } }) };
    manager.notifications = [{ id: 'srv-7', read: false, server: true }];
    manager.unreadCount = 1;

    await manager.markRead('srv-7');

    assert.equal(manager.notifications[0].read, false, 'the row stays unread');
    assert.equal(manager.unreadCount, 1, 'the badge count is untouched');
    delete globalThis.PlexiAPI;
});

test('a confirmed mark-read flips the row and lowers the badge', async () => {
    reset();
    globalThis.PlexiAPI = { request: async () => ({ success: true }) };
    manager.notifications = [{ id: 'srv-8', read: false, server: true }];
    manager.unreadCount = 1;

    await manager.markRead('srv-8');

    assert.equal(manager.notifications[0].read, true);
    assert.equal(manager.unreadCount, 0);
    delete globalThis.PlexiAPI;
});

// The gateway NOTIFICATION_UPDATE is how a read on another tab (or a server
// side mark) lands here. loadNotifications() keeps the *stored* entry for an
// id it already has, so the update has to persist: an in-memory-only read
// flag came back unread on the next load.
test('a gateway all-read update persists to local storage', async () => {
    reset();
    globalThis.NotificationManager = manager;
    const dispatch = await import('../../src/js/websocket-dispatch.js');
    manager.notifications = [{ id: 'srv-1', read: false, server: true }];
    manager.unreadCount = 1;

    dispatch.handleGatewayDispatch({}, 'NOTIFICATION_UPDATE', { all_read: true });

    assert.equal(manager.notifications[0].read, true);
    assert.equal(manager.unreadCount, 0);
    const stored = JSON.parse(localStorage.getItem(manager._storageKey()));
    assert.equal(stored[0].read, true, 'the read state survives the next load');
});

// The server scopes an all-read NOTIFICATION_UPDATE to the surface it
// cleared: a channel ack sends {channel_id, all_read}, a server read
// {server_id, all_read}, a thread read {thread_id, all_read}; only a global
// read-all sends {all_read} alone. The client treated every scoped update as
// global, so reading one channel wiped the bell badge and every other
// channel's mention row until the next feed load brought them back.
test('a channel-scoped gateway all-read only clears that channel', async () => {
    reset();
    globalThis.NotificationManager = manager;
    const dispatch = await import('../../src/js/websocket-dispatch.js');
    manager.notifications = [
        { id: 'srv-1', read: false, server: true, channel_id: 'c1' },
        { id: 'srv-2', read: false, server: true, channel_id: 'c2' },
    ];
    manager.unreadCount = 2;

    dispatch.handleGatewayDispatch({}, 'NOTIFICATION_UPDATE', { channel_id: 'c1', all_read: true });

    assert.equal(manager.notifications[0].read, true, 'the acknowledged channel clears');
    assert.equal(manager.notifications[1].read, false, 'another channel stays unread');
    assert.equal(manager.unreadCount, 1, 'the badge keeps the other channel');
    const stored = JSON.parse(localStorage.getItem(manager._storageKey()));
    assert.equal(stored.find(n => n.id === 'srv-2').read, false,
        'the surviving unread row is persisted as unread');
});

test('a server-scoped gateway all-read only clears that server', async () => {
    reset();
    globalThis.NotificationManager = manager;
    const dispatch = await import('../../src/js/websocket-dispatch.js');
    manager.notifications = [
        { id: 'srv-3', read: false, server: true, link: '/channels/s1/c1/m1' },
        { id: 'srv-4', read: false, server: true, link: '/channels/s2/c2/m2' },
    ];
    manager.unreadCount = 2;

    dispatch.handleGatewayDispatch({}, 'NOTIFICATION_UPDATE', { server_id: 's1', all_read: true });

    assert.equal(manager.notifications[0].read, true, 'the acknowledged server clears');
    assert.equal(manager.notifications[1].read, false, 'another server stays unread');
    assert.equal(manager.unreadCount, 1);
});

test('a gateway single-read update persists to local storage', async () => {
    reset();
    globalThis.NotificationManager = manager;
    const dispatch = await import('../../src/js/websocket-dispatch.js');
    manager.notifications = [{ id: 'srv-5', read: false, server: true }];
    manager.unreadCount = 1;

    dispatch.handleGatewayDispatch({}, 'NOTIFICATION_UPDATE', { id: '5', read: true });

    assert.equal(manager.notifications[0].read, true);
    const stored = JSON.parse(localStorage.getItem(manager._storageKey()));
    assert.equal(stored[0].read, true, 'the read state survives the next load');
});

// The list is a newest-first, 100-entry window: `_saveLocal` persists
// `slice(0, 100)` and the dropdown renders from the head. addNotification used
// to push the new row and truncate BEFORE sorting, so once the cap was reached
// the row it dropped was the one that had just arrived — it sat at the tail of
// the already-sorted array — and the unsorted, newest-less snapshot was then
// persisted. A live gateway notification after 100 stored rows disappeared
// entirely, badge and all.
test('a live notification past the cap evicts the oldest row, not the new one', () => {
    reset();
    const now = Date.now();
    manager.notifications = Array.from({ length: 100 }, (_, i) => ({
        id: `srv-old-${i}`,
        read: true,
        server: true,
        created_at: now - (i + 1) * 1000,
    }));

    manager.addNotification({ id: 'srv-new', read: false, server: true, created_at: now });

    assert.equal(manager.notifications.length, 100, 'the list stays capped at 100');
    assert.equal(manager.notifications[0].id, 'srv-new', 'newest-first order is preserved');
    assert.ok(manager.notifications.some((n) => n.id === 'srv-new'), 'the newest row survives');
    assert.ok(!manager.notifications.some((n) => n.id === 'srv-old-99'), 'the oldest row is evicted');

    const stored = JSON.parse(localStorage.getItem(manager._storageKey()));
    assert.equal(stored.length, 100);
    assert.equal(
        stored[0].id,
        'srv-new',
        'the persisted snapshot is newest-first and keeps the new row'
    );
});

test('a refused mark-all-read does not clear the badge', async () => {
    reset();
    globalThis.PlexiAPI = { request: async () => ({ error: { code: 500 } }) };
    manager.notifications = [
        { id: 'srv-9', read: false, server: true },
        { id: 'srv-10', read: false, server: true },
    ];
    manager.unreadCount = 2;

    await manager.markAllRead();

    assert.equal(manager.unreadCount, 2, 'the count is unchanged');
    assert.ok(manager.notifications.every(n => !n.read), 'the rows stay unread');
    delete globalThis.PlexiAPI;
});
