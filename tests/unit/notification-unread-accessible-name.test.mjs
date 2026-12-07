// A11y regression (WCAG 1.4.1 / 4.1.2): a notification row is a
// role="button" whose unread state was conveyed only visually -- the
// .unread background, the bolder title and the ::after dot (header.css).
// None of that reaches assistive tech: a screen-reader user tabbing
// through the dropdown heard title/preview/time for every row with no
// way to tell unread from read. Each row now carries an explicit
// aria-label that keeps the title/preview/time content and appends the
// read state, flipped whenever the row's read flag flips.
//
// Assertions are scalar facts read off the rendered rows (no happy-dom
// DOM deep-diff, which OOMs under the capped node test runner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
window.AppState = globalThis.AppState = { currentUser: { id: 'unread-label-user' } };
globalThis.formatTimestamp = () => 'just now';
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

function rowsById() {
    // Query only -- list() above resets innerHTML, which would wipe the
    // rows under inspection.
    const el = document.getElementById('notification-list');
    return new Map(
        [...el.querySelectorAll('.notification-item')]
            .map((item) => [item.dataset.id, item]),
    );
}

const base = (overrides = {}) => ({
    title: 'Alpha mention',
    content_preview: 'hello there',
    sender_id: 'sender-1',
    created_at: 1718452800000,
    server: true,
    ...overrides,
});

test('unread and read rows name their state in the accessible label', () => {
    reset();
    const el = list();
    manager.notifications = [
        base({ id: 'n-read', title: 'Beta mention', content_preview: 'seen already', read: true }),
        base({ id: 'n-unread', read: false }),
    ];
    manager.renderNotifications();

    const rows = rowsById();
    assert.equal(rows.size, 2, 'both rows rendered');
    const unread = rows.get('n-unread');
    const read = rows.get('n-read');
    assert.equal(unread.classList.contains('unread'), true, 'visual unread class kept');
    assert.equal(read.classList.contains('unread'), false, 'read row has no unread class');
    assert.equal(unread.getAttribute('role'), 'button', 'row keeps its button role');
    assert.equal(
        unread.getAttribute('aria-label'),
        'Alpha mention, hello there, just now, unread',
        'unread row names title, preview, time and unread state',
    );
    assert.equal(
        read.getAttribute('aria-label'),
        'Beta mention, seen already, just now, read',
        'read row names title, preview, time and read state',
    );
    assert.equal(el.querySelectorAll('.notification-item').length, 2);
});

test('flipping a row to read re-renders its accessible label', () => {
    reset();
    list();
    manager.notifications = [base({ id: 'n-flip', read: false })];
    manager.renderNotifications();
    assert.equal(
        rowsById().get('n-flip').getAttribute('aria-label'),
        'Alpha mention, hello there, just now, unread',
    );

    manager.notifications = [base({ id: 'n-flip', read: true })];
    manager.renderNotifications();
    assert.equal(
        rowsById().get('n-flip').getAttribute('aria-label'),
        'Alpha mention, hello there, just now, read',
        'label follows the read flag instead of going stale',
    );
});

test('a quote-bearing title cannot break out of the aria-label attribute', () => {
    reset();
    list();
    const evil = '"><img src=x onerror="window.__labelPwn=1">';
    manager.notifications = [base({ id: 'n-evil', title: evil, content_preview: '', read: false })];
    manager.renderNotifications();

    const item = rowsById().get('n-evil');
    assert.ok(item, 'row still renders');
    assert.equal(window.__labelPwn, undefined, 'no injected handler ran');
    assert.equal(item.querySelector('img'), null, 'payload is never parsed as markup');
    assert.equal(item.getAttribute('onerror'), null, 'no event-handler attribute injected');
    assert.equal(
        item.getAttribute('aria-label'),
        `${evil}, just now, unread`,
        'the title survives only as escaped attribute text',
    );
});
