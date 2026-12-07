// A11Y (WCAG 2.1.1): the notifications bell opens an ARIA-driven dropdown
// (aria-haspopup / aria-expanded) whose rows are focusable role="button"
// entries. Keyboard users could Tab into the list and activate a row with
// Enter, but ArrowDown/ArrowUp/Home/End did nothing: focus never moved
// between rows, so reaching a later notification in the height-bounded
// scroll viewport meant tabbing through every row in between. The rows
// implement menu-style arrow navigation. Scalar/attribute assertions only;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
window.AppState = globalThis.AppState = { currentUser: { id: 'u33-arrow-nav' } };
globalThis.formatTimestamp = () => 'just now';
globalThis.renderAvatar = () => {};
window.renderAvatar = () => {};
globalThis.updateTotalUnreadBadge = () => {};
window.PLEXICHAT_NOTIFICATIONS_READY = true;

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;
manager._initialized = true;
manager.browserEnabled = false;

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

function rows() {
    return [...document.getElementById('notification-list').querySelectorAll('.notification-item')];
}

function note(id, createdAt) {
    return {
        id,
        title: id,
        content_preview: '',
        sender_id: 'sender',
        created_at: createdAt,
        read: true,
        server: true,
    };
}

function press(el, key) {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
}

test('arrow keys move focus between notification rows', () => {
    manager.notifications = [note('a', 3), note('b', 2), note('c', 1)];
    list();
    manager.renderNotifications();
    const [a, b, c] = rows();
    assert.equal(rows().length, 3, 'three rows mounted');

    a.focus();
    assert.equal(document.activeElement === a, true, 'first row focused');

    press(a, 'ArrowDown');
    assert.equal(document.activeElement === b, true, 'ArrowDown moves to the next row');

    press(b, 'ArrowDown');
    assert.equal(document.activeElement === c, true, 'ArrowDown moves again');

    press(c, 'ArrowDown');
    assert.equal(document.activeElement === c, true, 'ArrowDown on the last row stays put');

    press(c, 'ArrowUp');
    assert.equal(document.activeElement === b, true, 'ArrowUp moves to the previous row');

    press(b, 'Home');
    assert.equal(document.activeElement === a, true, 'Home jumps to the first row');

    press(a, 'End');
    assert.equal(document.activeElement === c, true, 'End jumps to the last row');
});

test('handled arrow keys are consumed so the list does not also scroll', () => {
    manager.notifications = [note('a', 2), note('b', 1)];
    list();
    manager.renderNotifications();
    const [a] = rows();
    a.focus();

    const arrow = press(a, 'ArrowDown');
    assert.equal(arrow.defaultPrevented, true, 'ArrowDown default (scrolling) prevented');

    const home = press(a, 'Home');
    assert.equal(home.defaultPrevented, true, 'Home default prevented');
});
