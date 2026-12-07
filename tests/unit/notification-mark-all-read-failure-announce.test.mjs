// Regression: a failed "Mark all read" used to be console-only. The button's
// aria-busy state cleared and the unread rows stayed put, but nothing was ever
// announced — a screen-reader user who activated the action got zero feedback.
// The success path already emits a toast, so the failure path must announce
// through the same window.showToast bridge as an assertive `error` toast.
//
// Plain stubs + scalar assertions only — no happy-dom DOM deep-diff.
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
    // Isolate this suite from badge/list rendering so it pins only the failure
    // announcement path, not the already-covered count/unread behaviour.
    manager.updateBadge = () => {};
    manager.renderNotifications = () => {};
    markAllBtn.disabled = false;
    markAllBtn.attrs = {};
    toasts.length = 0;
}

function failureAnnounced() {
    return toasts.some(
        (t) => t.type === 'error'
            && String(t.message).includes('Failed to mark all notifications as read'),
    );
}

test('a refused read-all announces an assertive failure toast', async () => {
    seed();
    globalThis.PlexiAPI = {
        request: async () => ({ error: { code: 500, message: 'boom' } }),
    };

    await manager.markAllRead();

    assert.equal(failureAnnounced(), true,
        'a refused call must reach the AT announcement path as an error toast');
    assert.equal(toasts.some((t) => t.type === 'success'), false,
        'a refused call must not claim success');
    assert.equal(manager.unreadCount, 2, 'state regression guard: count unchanged');
    assert.equal(manager.notifications.every((n) => !n.read), true,
        'state regression guard: rows stay unread');
    delete globalThis.PlexiAPI;
});

test('a thrown read-all also announces the failure', async () => {
    seed();
    globalThis.PlexiAPI = {
        request: async () => { throw new Error('network down'); },
    };

    await manager.markAllRead();

    assert.equal(failureAnnounced(), true,
        'a network failure must be announced too, not just a resolved {error}');
    assert.equal(manager._markingAllRead, false, 'the in-flight guard still clears');
    assert.equal(markAllBtn.disabled, false, 'the button is still re-enabled');
    delete globalThis.PlexiAPI;
});

test('a confirmed read-all still announces the polite success toast', async () => {
    seed();
    globalThis.PlexiAPI = { request: async () => ({ success: true }) };

    await manager.markAllRead();

    assert.equal(failureAnnounced(), false, 'no failure toast on success');
    assert.equal(
        toasts.some((t) => t.type === 'success' && String(t.message).includes('marked as read')),
        true,
        'the existing success announcement is preserved',
    );
    delete globalThis.PlexiAPI;
});
