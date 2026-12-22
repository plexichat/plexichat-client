// Regression: "Mark All Read" is a server round-trip, and the gateway can
// deliver a new notification while it is in flight. The success handler used
// to read every row in the feed -- including rows that arrived after the
// request was issued -- and zero the badge. Those rows were never marked read
// on the server, so the client hid a fresh unread notification, persisted it
// as read, and the next load's `total_unread` disagreed with the list.
// The response may only clear the rows the request actually covered.
//
// Plain stubs + scalar assertions only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const toasts = [];

const markAllBtn = {
    disabled: false,
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    removeAttribute(name) { delete this.attrs[name]; },
    addEventListener() {},
};

globalThis.localStorage = {
    getItem() { return null; },
    setItem() {},
    removeItem() {},
};
globalThis.document = {
    getElementById(id) { return id === 'mark-all-read-btn' ? markAllBtn : null; },
    addEventListener() {},
};
globalThis.window = {
    addEventListener() {},
    AppState: { currentUser: { id: 'u1' } },
    showToast: (message, type) => toasts.push({ message, type }),
};
globalThis.AppState = globalThis.window.AppState;

await import('../../src/js/notifications.js');
const manager = globalThis.window.NotificationManager;
assert.ok(manager, 'notification manager singleton must be installed');

function seed() {
    manager.notifications = [
        { id: 'srv-1', read: false, server: true, created_at: 1 },
        { id: 'srv-2', read: false, server: true, created_at: 2 },
    ];
    manager.unreadCount = 2;
    // Isolate the read-all bookkeeping from the already-covered badge/list DOM.
    manager.updateBadge = () => {};
    manager.renderNotifications = () => {};
    markAllBtn.disabled = false;
    markAllBtn.attrs = {};
    toasts.length = 0;
}

test('a notification arriving during read-all stays unread and keeps the badge', async () => {
    seed();
    let resolveRequest;
    const gate = new Promise((res) => { resolveRequest = res; });
    globalThis.PlexiAPI = { request: async () => gate };

    const pending = manager.markAllRead();

    // Gateway NOTIFICATION_CREATE lands while the PUT is in flight.
    manager.addServerNotification({
        id: '3',
        title: 'New mention',
        read: false,
        created_at: 3,
    });
    const arriving = manager.notifications.find((n) => n.id === 'srv-3');
    assert.ok(arriving, 'the live notification was merged into the feed');
    assert.equal(manager.unreadCount, 3, 'the arrival raised the badge while pending');

    resolveRequest({ success: true });
    await pending;

    assert.equal(arriving.read, false, 'the row the server never marked read stays unread');
    assert.equal(manager.unreadCount, 1, 'only the arrived unread row remains counted');
    assert.equal(
        manager.notifications.find((n) => n.id === 'srv-1').read,
        true,
        'rows that existed when the request was issued are cleared',
    );
    assert.equal(
        manager.notifications.find((n) => n.id === 'srv-2').read,
        true,
    );
    delete globalThis.PlexiAPI;
});

test('read-all still zeroes the badge when nothing arrives meanwhile', async () => {
    seed();
    globalThis.PlexiAPI = { request: async () => ({ success: true }) };

    await manager.markAllRead();

    assert.equal(manager.unreadCount, 0);
    assert.equal(manager.notifications.every((n) => n.read), true);
    delete globalThis.PlexiAPI;
});
