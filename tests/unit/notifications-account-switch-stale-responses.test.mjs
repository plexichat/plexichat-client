// A same-tab account switch keeps this tab's modules loaded. notifications.js
// already drops the previous account's in-memory feed when the feed owner
// changes, but its awaited continuations were not fenced to the account that
// started them. After a switch:
//  - loadNotifications() merged the fetched page into the new account's feed
//    and persisted it under the new account's storage key;
//  - markRead() decremented the new account's unread count;
//  - markAllRead() marked the new account's rows read and zeroed its badge.
// Each request must capture the feed owner at start and drop its continuation
// once the owner changed.
//
// Plain stubs + scalar assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
    clear() { storage.clear(); },
};

const AppState = { currentUser: null };
const toasts = [];
globalThis.window = {
    AppState,
    addEventListener() {},
    showToast(message, type) { toasts.push({ message, type }); },
};
globalThis.AppState = AppState;
globalThis.document = {
    getElementById() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
};

await import('../../src/js/notifications.js');
const manager = globalThis.window.NotificationManager;
assert.ok(manager, 'notification manager singleton must be installed');

const feedKey = (userId) => `plexichat-notifications:${userId}`;

/** Flip the signed-in identity the way a same-tab switch does, then reconcile. */
function signIn(userId) {
    AppState.currentUser = userId ? { id: userId } : null;
    globalThis.window.syncNotificationFeedOwner();
}

function deferred() {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    return { promise, resolve };
}

function serverRow(id, preview, extra = {}) {
    return {
        id: `srv-${id}`,
        title: 'Mention',
        content_preview: preview,
        sender_id: 'sender',
        channel_id: 'channel',
        read: false,
        created_at: Number(id) || 1,
        server: true,
        ...extra,
    };
}

test('a notification load that lands after an account switch is dropped', async () => {
    storage.clear();
    toasts.length = 0;
    signIn('user-A');
    manager.notifications = [];
    manager.unreadCount = 0;

    const gate = deferred();
    globalThis.PlexiAPI = {
        baseUrl: 'https://plexichat.example',
        request: () => gate.promise,
    };

    const pending = manager.loadNotifications();
    // Same tab, second account: the module-level feed is reconciled to B.
    signIn('user-B');
    // B's own cached page is what a stale merge would overwrite.
    storage.set(feedKey('user-B'), JSON.stringify([serverRow(2, 'B private')]));

    gate.resolve({
        notifications: [{
            id: 1,
            type: 'mention',
            title: 'A private',
            content_preview: 'A private',
            link: '/channels/1/1/1',
            read: false,
            created_at: 1,
        }],
        total_unread: 1,
    });
    await pending;

    assert.equal(
        manager.notifications.some((n) => n.content_preview === 'A private'),
        false,
        'the previous account page must not enter the new account feed',
    );
    const persisted = JSON.parse(storage.get(feedKey('user-B')) || '[]');
    assert.equal(
        persisted.some((n) => n.content_preview === 'A private'),
        false,
        'the previous account page must not be persisted under the new account key',
    );
    delete globalThis.PlexiAPI;
});

test('a mark-read that lands after an account switch does not lower the new count', async () => {
    storage.clear();
    toasts.length = 0;
    signIn('user-A');
    manager.notifications = [serverRow(1, 'A unread')];
    manager.unreadCount = 1;

    const gate = deferred();
    globalThis.PlexiAPI = { request: () => gate.promise };

    const pending = manager.markRead('srv-1');
    signIn('user-B');
    manager.notifications = [serverRow(2, 'B unread')];
    manager.unreadCount = 1;

    gate.resolve({ success: true });
    await pending;

    assert.equal(
        manager.unreadCount,
        1,
        'the previous account read outcome must not lower the new account unread count',
    );
    assert.equal(manager.notifications[0].read, false, 'the new account row stays unread');
    delete globalThis.PlexiAPI;
});

test('a mark-all-read that lands after an account switch leaves the new account unread', async () => {
    storage.clear();
    toasts.length = 0;
    signIn('user-A');
    manager.notifications = [serverRow(1, 'A unread')];
    manager.unreadCount = 1;

    const gate = deferred();
    globalThis.PlexiAPI = { request: () => gate.promise };

    const pending = manager.markAllRead();
    signIn('user-B');
    manager.notifications = [serverRow(2, 'B unread')];
    manager.unreadCount = 1;
    storage.set(feedKey('user-B'), JSON.stringify([serverRow(2, 'B unread')]));

    gate.resolve({ success: true });
    await pending;

    assert.equal(manager.unreadCount, 1, 'the new account unread count is not cleared');
    assert.equal(manager.notifications[0].read, false, 'the new account row stays unread');
    const persisted = JSON.parse(storage.get(feedKey('user-B')) || '[]');
    assert.equal(persisted[0].read, false, 'the new account mirror is not persisted as read');
    assert.equal(
        toasts.some((t) => t.type === 'success'),
        false,
        'no success toast for an operation the new account never ran',
    );
    delete globalThis.PlexiAPI;
});
