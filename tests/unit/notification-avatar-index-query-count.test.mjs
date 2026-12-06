// Perf/security regression for the notification dropdown avatar pass.
//
// renderNotifications() used to call document.getElementById() once per
// visible notification (up to MAX_RENDERED_NOTIFICATIONS = 30) on EVERY
// addNotification / markRead / markAllRead / load, even when the row markup was
// unchanged. That is N full-document lookups for one render, repeated on bursts
// of gateway packets. The pass now builds one id -> element index from the
// current DOM and resolves each avatar with an O(1) Map lookup. The index is
// rebuilt on every call (never module-cached), so a channel/account switch
// cannot reuse stale rows, and no untrusted id is ever interpolated into a
// CSS selector.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

window.AppState = { currentUser: { id: 'user-A' } };
globalThis.formatTimestamp = (ts) => `t${ts}`;
globalThis.updateTotalUnreadBadge = () => {};
window.PLEXICHAT_NOTIFICATIONS_READY = true; // skip the DOMContentLoaded init()

const avatarCalls = [];
globalThis.renderAvatar = (el, info) => { avatarCalls.push({ el, info }); };
window.renderAvatar = globalThis.renderAvatar;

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

function makeNotifications(count, prefix) {
    return Array.from({ length: count }, (_, i) => ({
        id: `${prefix}-srv-${i}`,
        title: `${prefix} title ${i}`,
        content_preview: `${prefix} preview ${i}`,
        sender_id: `${prefix}-sender-${i}`,
        created_at: 1718452800000 + i,
        read: false,
        server: true,
    }));
}

/** Count document.getElementById calls issued while `fn` runs. */
function countGetElementById(fn) {
    const real = document.getElementById.bind(document);
    let calls = 0;
    document.getElementById = (id) => {
        calls += 1;
        return real(id);
    };
    try {
        fn();
    } finally {
        document.getElementById = real;
    }
    return calls;
}

const N = 30; // MAX_RENDERED_NOTIFICATIONS

test('renderNotifications resolves all avatar rows with at most one DOM lookup', () => {
    list().innerHTML = '';
    manager.notifications = [];
    manager.renderNotifications(); // settle the per-account feed owner

    manager.notifications = makeNotifications(N, 'count');
    avatarCalls.length = 0;

    const queries = countGetElementById(() => manager.renderNotifications());

    // Before the fix this was one full-document getElementById PER visible row
    // (plus the one for the list itself), i.e. N + 1 lookups for a single pass.
    assert.ok(
        queries <= 1,
        `expected at most one getElementById for ${N} avatar rows, got ${queries}`,
    );

    // The optimization must not change which elements are updated.
    assert.equal(avatarCalls.length, N, 'every visible row still gets its avatar rendered');
    const mounted = [...list().querySelectorAll('.notification-avatar')];
    assert.equal(mounted.length, N);
    for (let i = 0; i < N; i++) {
        assert.ok(avatarCalls[i].el === mounted[i], `row ${i} avatar is the mounted element`);
        assert.equal(
            avatarCalls[i].info.id,
            manager.notifications[i].sender_id,
            `row ${i} avatar is rendered for the right sender`,
        );
    }
});

test('avatar index is rebuilt from the current DOM, so an account switch cannot update stale rows', () => {
    window.AppState = { currentUser: { id: 'user-A' } };
    list().innerHTML = '';
    avatarCalls.length = 0;
    manager.notifications = makeNotifications(3, 'acctA');
    manager.renderNotifications();
    assert.equal(avatarCalls.length, 3);

    // Switch identity and swap the DOM out from under the module. The manager
    // drops the old feed on the owner change; settle that first, then feed it
    // only the new account's rows.
    window.AppState = { currentUser: { id: 'user-B' } };
    const replacement = document.createElement('div');
    replacement.id = 'notification-list';
    list().replaceWith(replacement);
    manager.notifications = [];
    manager.renderNotifications();

    // A stale row from the old account, left in the swapped-in container. A
    // module-cached index would keep pointing at it; a per-event index cannot.
    const stale = document.createElement('div');
    stale.className = 'notification-avatar';
    stale.id = 'notif-avatar-acctA-srv-0';
    replacement.appendChild(stale);

    avatarCalls.length = 0;
    manager.notifications = makeNotifications(4, 'acctB');
    manager.renderNotifications();

    assert.equal(avatarCalls.length, 4, 'only the new account rows are rendered');
    const mounted = [...replacement.querySelectorAll('.notification-avatar')];
    assert.equal(mounted.length, 4);
    assert.ok(!mounted.includes(stale), 'the stale row is not part of the current index');
    for (let i = 0; i < 4; i++) {
        assert.ok(avatarCalls[i].el === mounted[i], 'no stale element from the previous account is touched');
        assert.equal(avatarCalls[i].info.id, `acctB-sender-${i}`);
    }
});

test('untrusted notification ids cannot widen the avatar lookup', () => {
    window.AppState = { currentUser: { id: 'user-B' } };
    list().innerHTML = '';
    const hostile = 'x\"],[id=\"notif-avatar-victim\"';
    manager.notifications = [
        {
            id: hostile,
            title: 'hostile',
            content_preview: '',
            sender_id: 'attacker',
            created_at: 1718452800001,
            read: false,
            server: true,
        },
        {
            id: 'victim',
            title: 'victim',
            content_preview: '',
            sender_id: 'innocent',
            created_at: 1718452800002,
            read: false,
            server: true,
        },
    ];
    avatarCalls.length = 0;
    manager.renderNotifications();

    assert.equal(avatarCalls.length, 2, 'both rows are rendered without a selector error');
    const byId = new Map([...list().querySelectorAll('.notification-avatar')]
        .map((el) => [el.id.slice('notif-avatar-'.length), el]));
    const hostileRow = byId.get(hostile);
    const victimRow = byId.get('victim');
    assert.ok(hostileRow, 'the escaped hostile id still produces one avatar element');
    assert.ok(victimRow, 'the unrelated row is still mounted');
    assert.ok(avatarCalls.some((c) => c.el === hostileRow && c.info.id === 'attacker'));
    assert.ok(avatarCalls.some((c) => c.el === victimRow && c.info.id === 'innocent'));
});
