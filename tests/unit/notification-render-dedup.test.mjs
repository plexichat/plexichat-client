/**
 * Perf regression: NotificationManager.renderNotifications() is called by every
 * addNotification / markRead / markAllRead / load and by duplicate gateway
 * packets. Most of those leave the visible window byte-for-byte unchanged, but
 * the renderer used to assign `list.innerHTML = ...` on every call, reparsing
 * every row and rebinding every click/keydown listener for no visible change.
 *
 * The renderer now keeps a JSON-encoded render key on the list element. JSON
 * (never a delimiter join) means a server-supplied id/title/preview cannot
 * collide with a different row list, the formatted timestamp keeps a relative
 * label from going stale, and `childElementCount` prevents an external
 * `innerHTML = ''` from reusing a stale key.
 *
 * Assertions are booleans/counters only: happy-dom deep-diff of whole DOM trees
 * OOMs in this workspace.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

let timeCalls = 0;
globalThis.formatTimestamp = (ts) => { timeCalls += 1; return `t${ts}`; };
globalThis.renderAvatar = () => {};
window.renderAvatar = globalThis.renderAvatar;
globalThis.updateTotalUnreadBadge = () => {};
window.PLEXICHAT_NOTIFICATIONS_READY = true; // skip the DOMContentLoaded init()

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
    return el;
}

function reset() {
    const el = list();
    el.innerHTML = '';
    delete el._notificationRenderKey;
    manager.notifications = [];
    manager.unreadCount = 0;
    timeCalls = 0;
}

function note(id, title, overrides = {}) {
    return {
        id,
        title,
        content_preview: `${title} preview`,
        sender_id: `${id}-sender`,
        created_at: 1718452800000,
        read: false,
        server: true,
        ...overrides,
    };
}

function firstRow() {
    return list().querySelector('.notification-item');
}

test('repeated identical renders keep the same row nodes (no innerHTML reparse)', () => {
    reset();
    manager.notifications = [note('a', 'Alpha'), note('b', 'Beta')];
    manager.renderNotifications();

    const el = list();
    const rowA = firstRow();
    assert.ok(rowA, 'first render mounted a row');

    for (let i = 0; i < 40; i += 1) manager.renderNotifications();

    assert.ok(firstRow() === rowA, 'identical packets reuse the exact same row node');
    assert.ok(el.querySelectorAll('.notification-item').length === 2, 'row count unchanged');
    assert.ok(el.textContent.includes('Alpha') && el.textContent.includes('Beta'),
        'visible labels preserved across the repeated renders');
});

test('a changed visible field re-renders and keeps escaping canonical', () => {
    reset();
    manager.notifications = [note('a', 'Alpha')];
    manager.renderNotifications();
    const before = firstRow();

    const evil = '<img src=x onerror="window.__dedupPwn=1">';
    manager.notifications = [note('a', evil)];
    manager.renderNotifications();
    const after = firstRow();

    assert.ok(after !== before, 'a real title change must re-render the row');
    assert.ok(window.__dedupPwn === undefined, 'no injected handler ran');
    assert.ok(after.querySelector('img') === null, 'payload is never parsed as markup');
    assert.ok(after.querySelector('[onerror]') === null, 'no event-handler attribute injected');
    assert.ok(after.textContent.includes(evil), 'payload survives only as escaped text');

    // A repeat of the new state is again a no-op.
    manager.renderNotifications();
    assert.ok(firstRow() === after, 'repeat of the changed state is deduped too');
});

test('JSON key cannot collide across differently shaped row lists', () => {
    reset();
    // A naive `join(',')` key would make these two lists look identical.
    manager.notifications = [note('x,y', 'One'), note('z', 'Two')];
    manager.renderNotifications();
    const before = firstRow();
    const beforeText = list().textContent;

    manager.notifications = [note('x', 'y,z'), note('Two')];
    manager.renderNotifications();

    assert.ok(firstRow() !== before, 'a different row list must re-render');
    assert.ok(list().textContent !== beforeText, 'the rendered content actually changed');
    assert.ok(list().textContent.includes('One') === false, 'stale labels from the other list never surface');
});

test("the key lives on the element, so it can't leak across lists or an external clear", () => {
    reset();
    manager.notifications = [note('a', 'Alpha')];
    manager.renderNotifications();
    const original = list();
    const row = firstRow();

    // Simulate a different channel/user: a fresh list element with the same
    // notifications must render its own rows, not reuse the other element's key.
    original.remove();
    const el2 = document.createElement('div');
    el2.id = 'notification-list';
    document.body.appendChild(el2);
    manager.renderNotifications();
    assert.ok(firstRow() !== row, 'a fresh list mounts its own rows');
    assert.ok(firstRow().parentElement === el2, 'rows belong to the current list');

    // An external innerHTML clear must not leave a stale "unchanged" key.
    el2.innerHTML = '';
    manager.renderNotifications();
    assert.ok(firstRow() !== null, 'rows are rebuilt after an external clear');
});

test('empty state is deduped and a later notification paints fresh', () => {
    reset();
    manager.notifications = [];
    manager.renderNotifications();
    const empty = list().firstElementChild;
    assert.ok(empty !== null && empty.classList.contains('notification-empty'),
        'empty state rendered');

    for (let i = 0; i < 10; i += 1) manager.renderNotifications();
    assert.ok(list().firstElementChild === empty, 'repeated empty renders are deduped');

    manager.notifications = [note('n', 'New')];
    manager.renderNotifications();
    assert.ok(firstRow() !== null, 'a new notification paints after the empty state');
    assert.ok(list().firstElementChild !== empty, 'the empty placeholder was replaced');
    assert.ok(list().textContent.includes('New'), 'new label visible');
});
