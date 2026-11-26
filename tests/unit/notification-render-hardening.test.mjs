import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// notifications.js is a classic script that reads its escaping helpers from
// `window` at render time, so the happy-dom globals must exist before import.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Faithful copies of the production helpers from src/js/ui/sanitize.js.
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeHtml;
globalThis.formatTimestamp = () => 'just now';
globalThis.renderAvatar = () => {};
window.renderAvatar = () => {};
globalThis.updateTotalUnreadBadge = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

function reset() {
    manager._initialized = true; // keep the DOMContentLoaded init() from touching our fixtures
    manager.browserEnabled = false;
    manager.notifications = [];
    manager.unreadCount = 0;
    localStorage.clear();
}

function notificationList() {
    let list = document.getElementById('notification-list');
    if (!list) {
        list = document.createElement('div');
        list.id = 'notification-list';
        document.body.appendChild(list);
    }
    return list;
}

// The server/gateway controls notification ids (`srv-<id>`, `friend-<user_id>`).
// renderNotifications() interpolated that id straight into `data-id="..."` and
// `id="notif-avatar-..."`. A quote in the id broke out of the attribute and let
// an attacker inject arbitrary markup / event handlers into the dropdown via a
// single stored notification (stored XSS).
test('notification ids are escaped in DOM attribute sinks (stored XSS)', () => {
    reset();
    const list = notificationList();
    const evilId = 'srv-1"><img src=x onerror="window.__pwned=1">';

    manager.notifications = [{
        id: evilId,
        title: 'Hello',
        content_preview: 'preview',
        created_at: 1700000000000,
        read: false,
    }];
    manager.renderNotifications();

    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img> element');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected event-handler attribute');
    const item = list.querySelector('.notification-item');
    assert.ok(item, 'the legitimate notification item still renders');
    assert.equal(item.dataset.id, evilId, 'the raw id round-trips through dataset for click handling');
});

// Muted-channel ids are per-user preferences. They were persisted under one
// global localStorage key, so switching accounts in the same browser profile
// silently inherited (and then over-wrote) another user's mute list — a
// cross-user state leak.
test('muted channels are stored per user, not in one shared key', () => {
    reset();
    window.AppState = globalThis.AppState = { currentUser: { id: 'userA' } };
    manager.loadMutedChannels();
    manager.muteChannel('channel-1');
    const aKey = manager._mutedStorageKey();

    window.AppState = globalThis.AppState = { currentUser: { id: 'userB' } };
    manager.loadMutedChannels();
    assert.equal(manager.isChannelMuted('channel-1'), false, 'user B does not inherit user A mutes');
    assert.notEqual(manager._mutedStorageKey(), aKey, 'the storage key is user-scoped');

    window.AppState = globalThis.AppState = { currentUser: { id: 'userA' } };
    manager.loadMutedChannels();
    assert.equal(manager.isChannelMuted('channel-1'), true, "user A's mutes survive the switch back");

    localStorage.clear();
});
