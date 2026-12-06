/**
 * Usability regression guard for the notification dropdown list.
 *
 * The feed is stored newest-first, so when a user has a mix of read and unread
 * notifications the unread rows are interleaved with already-seen ones and get
 * buried in the 320px scroll viewport. Group unread rows ahead of read rows in
 * the rendered list so "what is new" is a single contiguous block at the top.
 *
 * Assertions stay on scalars/booleans read off the rendered rows (no
 * happy-dom DOM deep-diff, which OOMs here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
window.AppState = globalThis.AppState = { currentUser: { id: 'grouping-user' } };

globalThis.formatTimestamp = globalThis.formatTimestamp || (() => 'just now');
globalThis.renderAvatar = () => {};
window.renderAvatar = () => {};
globalThis.updateTotalUnreadBadge = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

function reset() {
    manager._initialized = true;
    manager.browserEnabled = false;
    manager.notifications = [];
    manager.unreadCount = 0;
    manager._lastCount = 0;
    localStorage.clear();
}

function list() {
    let el = document.getElementById('notification-list');
    if (!el) {
        el = document.createElement('div');
        el.id = 'notification-list';
        document.body.appendChild(el);
    }
    el.innerHTML = '';
    el._notificationRenderKey = undefined;
    return el;
}

// Stored feed is chronological (newest first); unread/read are interleaved.
const interleaved = () => [
    { id: 'read-a', title: 'Read (newest)', content_preview: '', read: true, created_at: 4000 },
    { id: 'unread-a', title: 'Unread (newer)', content_preview: '', read: false, created_at: 3000 },
    { id: 'read-b', title: 'Read (older)', content_preview: '', read: true, created_at: 2000 },
    { id: 'unread-b', title: 'Unread (oldest)', content_preview: '', read: false, created_at: 1000 },
];

test('unread notifications are grouped ahead of read notifications', () => {
    reset();
    const el = list();
    manager.notifications = interleaved();
    manager.renderNotifications();

    const flags = [...el.querySelectorAll('.notification-item')]
        .map(item => item.classList.contains('unread'));
    // Unread first, then read: [u, u, r, r] rather than the feed's [r, u, r, u].
    assert.equal(flags.length, 4);
    assert.equal(flags[0], true);
    assert.equal(flags[1], true);
    assert.equal(flags[2], false);
    assert.equal(flags[3], false);
});

test('grouping preserves recency within each group and does not mutate the feed', () => {
    reset();
    const el = list();
    manager.notifications = interleaved();
    manager.renderNotifications();

    const ids = [...el.querySelectorAll('.notification-item')].map(item => item.dataset.id);
    // Newest unread first, then newest read first.
    assert.equal(ids[0], 'unread-a');
    assert.equal(ids[1], 'unread-b');
    assert.equal(ids[2], 'read-a');
    assert.equal(ids[3], 'read-b');

    // The stored feed stays chronological: counts, markRead and deep links are
    // driven by this array, so grouping must be presentation-only.
    assert.equal(manager.notifications[0].id, 'read-a');
    assert.equal(manager.notifications[1].id, 'unread-a');
    assert.equal(manager.notifications[2].id, 'read-b');
    assert.equal(manager.notifications[3].id, 'unread-b');
});
