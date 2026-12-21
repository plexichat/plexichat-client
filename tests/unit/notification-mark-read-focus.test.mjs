// A11Y (WCAG 2.4.3): activating a notification row marks it read, which
// re-groups the list (the row moves out of the unread block) and replaces
// #notification-list's innerHTML. The focused row is detached and focus falls
// back to <body>, so a keyboard user who just read one notification is
// stranded outside the dropdown. The renderer already preserves the reader's
// scroll offset across the same rebuild; it must preserve focus too, landing
// on the row that slides into the activated slot (the repo's refocus*
// convention) instead of dropping to the document.
//
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
window.AppState = globalThis.AppState = { currentUser: { id: 'focus-preserve-user' } };
globalThis.formatTimestamp = () => 'just now';
globalThis.renderAvatar = () => {};
window.renderAvatar = () => {};
globalThis.updateTotalUnreadBadge = () => {};
window.PLEXICHAT_NOTIFICATIONS_READY = true; // skip DOMContentLoaded init()

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;
manager._initialized = true;
manager.browserEnabled = false;

function chrome() {
    let list = document.getElementById('notification-list');
    if (!list) {
        list = document.createElement('div');
        list.id = 'notification-list';
        list.setAttribute('tabindex', '0');
        document.body.appendChild(list);
    }
    let dropdown = document.getElementById('notification-dropdown');
    if (!dropdown) {
        dropdown = document.createElement('div');
        dropdown.id = 'notification-dropdown';
        document.body.appendChild(dropdown);
    }
    return { list, dropdown };
}

function reset(rows) {
    const { list, dropdown } = chrome();
    list.innerHTML = '';
    list._notificationRenderKey = undefined;
    dropdown.classList.remove('hidden');
    manager.notifications = rows;
    manager.unreadCount = rows.filter((row) => !row.read).length;
    manager._lastCount = manager.unreadCount;
    manager._loadFailed = false;
    localStorage.clear();
}

function note(id, read, createdAt) {
    return {
        id,
        title: id,
        content_preview: '',
        sender_id: 'sender',
        created_at: createdAt,
        read,
        server: false,
    };
}

function rows() {
    return [...document.getElementById('notification-list').querySelectorAll('.notification-item')];
}

function press(el, key) {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
}

test('activating an unread row keeps focus in the list after the grouped re-render', () => {
    reset([note('unread-a', false, 300), note('unread-b', false, 200), note('read-c', true, 100)]);
    manager.renderNotifications();

    const first = rows()[0];
    first.focus();
    assert.equal(document.activeElement === first, true, 'precondition: the row holds focus');

    press(first, 'Enter');

    assert.equal(manager.notifications.find((n) => n.id === 'unread-a').read, true,
        'precondition: activation marked the row read');
    assert.equal(rows().map((row) => row.dataset.id).join(','), 'unread-b,unread-a,read-c',
        'precondition: the read row moved behind the remaining unread block');
    assert.equal(document.activeElement === document.body, false,
        'focus must not fall back to <body> when the list is rebuilt');
    assert.equal(document.activeElement.classList.contains('notification-item'), true,
        'focus stays on a notification row');
    assert.equal(document.activeElement.dataset.id, 'unread-b',
        'focus lands on the row that slid into the activated slot');
});

test('reading the last unread row keeps focus on a row when the unread block empties', () => {
    reset([note('only-unread', false, 300), note('read-a', true, 200)]);
    manager.renderNotifications();

    const first = rows()[0];
    first.focus();
    press(first, 'Enter');

    assert.equal(manager.notifications.every((n) => n.read), true,
        'precondition: every row is read, so the unread block is empty');
    assert.equal(rows().filter((row) => row.classList.contains('unread')).length, 0);
    assert.equal(document.activeElement === document.body, false,
        'an emptied unread block must keep the keyboard user inside the list');
    assert.equal(document.activeElement.classList.contains('notification-item'), true);
});

test('a rebuild does not pull focus into a closed dropdown', () => {
    reset([note('a', false, 300), note('b', false, 200)]);
    manager.renderNotifications();

    const first = rows()[0];
    first.focus();
    document.getElementById('notification-dropdown').classList.add('hidden');

    press(first, 'Enter');

    assert.equal(manager.notifications.find((n) => n.id === 'a').read, true,
        'precondition: the row was still marked read');
    assert.equal(document.activeElement.classList.contains('notification-item'), false,
        'a hidden dropdown must not receive focus back');
});

test('an unchanged render leaves the focused row alone', () => {
    reset([note('a', true, 300), note('b', true, 200)]);
    manager.renderNotifications();

    const first = rows()[0];
    first.focus();
    manager.renderNotifications();

    assert.equal(document.activeElement === first, true,
        'the deduped render must not touch focus');
});
