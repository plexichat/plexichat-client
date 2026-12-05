// Bounded regression: "Mark All Read" is an async server round-trip, but the
// button gave no in-progress feedback and was never guarded against repeat
// clicks. A slow network (or an impatient double-click) therefore fired
// duplicate `PUT .../read-all` requests with zero visual acknowledgement until
// the request settled. Scalar assertions + plain stubs only (no happy-dom
// DOM deep-diff).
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
    // Isolate this suite from badge/list rendering so it pins only the button
    // feedback + submit guard, not the already-covered count/unread behaviour.
    manager.updateBadge = () => {};
    manager.renderNotifications = () => {};
    markAllBtn.disabled = false;
    markAllBtn.attrs = {};
    toasts.length = 0;
}

test('rapid repeated clicks issue a single read-all request', async () => {
    seed();
    let calls = 0;
    let resolveRequest;
    const gate = new Promise((res) => { resolveRequest = res; });
    globalThis.PlexiAPI = {
        request: async () => { calls += 1; return gate; },
    };

    const first = manager.markAllRead();
    const second = manager.markAllRead();

    assert.equal(calls, 1, 'a second click while one is in flight must not issue another request');

    resolveRequest({ success: true });
    await Promise.all([first, second]);
    delete globalThis.PlexiAPI;
});

test('the mark-all-read button exposes an in-progress state and clears it after settling', async () => {
    seed();
    let resolveRequest;
    const gate = new Promise((res) => { resolveRequest = res; });
    globalThis.PlexiAPI = {
        request: async () => gate,
    };

    const pending = manager.markAllRead();

    assert.equal(markAllBtn.disabled, true, 'button is disabled while the request is in flight');
    assert.equal(markAllBtn.attrs['aria-busy'], 'true', 'button is exposed as busy while in flight');

    resolveRequest({ success: true });
    await pending;

    assert.equal(markAllBtn.disabled, false, 'button is re-enabled once the request settles');
    assert.equal(markAllBtn.attrs['aria-busy'], undefined, 'busy state is removed after settling');
    // Read semantics deliberately unchanged by the feedback fix.
    assert.equal(manager.unreadCount, 0);
    assert.equal(manager.notifications.length, 2, 'both seeded notifications remain, so the every() check below is non-vacuous');
    assert.equal(manager.notifications.every((n) => n.read), true);
    assert.equal(toasts.some((t) => t.message.includes('marked as read')), true);
    delete globalThis.PlexiAPI;
});
