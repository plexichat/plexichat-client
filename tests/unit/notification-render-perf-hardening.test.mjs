// Perf + security regression for the notification dropdown render path.
//
// NotificationManager.renderNotifications() used to rebuild one DOM row (and
// format one timestamp, render one avatar and bind two listeners) per stored
// notification on *every* addNotification / markRead / load. The feed is capped
// at 100, so a full re-render did 100x redundant work. The renderer now mounts
// only the newest window and memoizes the pure derived values with value-based
// keys. These tests pin the mount cap, prove the visible markup is unchanged,
// and re-check that the XSS guards were not weakened.
//
// Perf is asserted through deterministic call counters (formatTimestamp /
// renderAvatar) rather than wall-clock thresholds.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { escapeHtml, escapeAttribute } from '../../src/js/ui/sanitize.js';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

const CAP = 30; // MAX_RENDERED_NOTIFICATIONS in src/js/notifications.js
let timeCalls = 0;
let avatarCalls = 0;
globalThis.formatTimestamp = (ts) => { timeCalls += 1; return `t${ts}`; };
globalThis.renderAvatar = () => { avatarCalls += 1; };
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
    manager.notifications = [];
    manager.unreadCount = 0;
    timeCalls = 0;
    avatarCalls = 0;
}

function makeNotifications(count, prefix = 'n') {
    // Distinct timestamps per prefix: the module-level memo cache is shared
    // across tests, so reusing the same created_at would produce cache hits.
    const salt = [...prefix].reduce((a, c) => a * 31 + c.charCodeAt(0), 0) % 1000000;
    return Array.from({ length: count }, (_, i) => ({
        id: `${prefix}-srv-${i}`,
        title: `${prefix} Notification ${i}`,
        content_preview: `${prefix} Preview ${i}`,
        sender_id: `${prefix}-user-${i}`,
        created_at: 1718452800000 + salt + i,
        read: false,
        server: true,
    }));
}

// Reference template: byte-for-byte the production row markup. If the
// hardened renderer changes what a visible row contains, innerHTML comparison
// against this reference fails. Uses the same statically imported escapers.
function referenceHtml(notifications) {
    return notifications.map((notif) => {
        const safeId = escapeAttribute(notif.id);
        // The row carries an explicit accessible name: title, preview, time and
        // the unread/read state, each escaped on its own.
        const labelParts = [escapeAttribute(notif.title || 'New notification')];
        if (notif.content_preview) labelParts.push(escapeAttribute(notif.content_preview));
        labelParts.push(escapeAttribute(`t${notif.created_at}`));
        labelParts.push(notif.read ? 'read' : 'unread');
        return `
            <div class="notification-item ${notif.read ? '' : 'unread'}" data-id="${safeId}" role="button" tabindex="0" aria-label="${labelParts.join(', ')}">
                <div class="notification-avatar" id="notif-avatar-${safeId}"></div>
                <div class="notification-content">
                    <div class="notification-title">${escapeHtml(notif.title || 'New notification')}</div>
                    <div class="notification-preview">${escapeHtml(notif.content_preview || '')}</div>
                    <div class="notification-time">${escapeHtml(`t${notif.created_at}`)}</div>
                </div>
            </div>
        `;
    }).join('');
}

test('mount cap: a full feed renders only the newest window', () => {
    reset();
    manager.notifications = makeNotifications(100, 'cap');
    manager.renderNotifications();

    const rows = list().querySelectorAll('.notification-item');
    assert.equal(rows.length, CAP, `only ${CAP} rows are mounted, got ${rows.length}`);
    assert.equal(rows[0].dataset.id, 'cap-srv-0', 'the head of the newest-first feed is shown');
    assert.equal(list().textContent.includes('cap Notification 30'), false,
        'notifications past the window are never mounted');
    assert.ok(avatarCalls <= CAP, `avatars are bounded too, got ${avatarCalls}`);
});

test('identical visible content: mounted rows match the original full render', () => {
    reset();
    manager.notifications = makeNotifications(100, 'same');
    manager.renderNotifications();

    const reference = document.createElement('div');
    reference.innerHTML = referenceHtml(manager.notifications.slice(0, CAP));
    assert.equal(list().innerHTML, reference.innerHTML,
        'the visible window is byte-identical to the previous full render');
});

test('small feeds still render every row', () => {
    reset();
    manager.notifications = makeNotifications(3, 'small');
    manager.renderNotifications();
    assert.equal(list().querySelectorAll('.notification-item').length, 3);
});

test('memoized derived values use correct, value-based keys', () => {
    reset();
    manager.notifications = makeNotifications(3, 'memo');
    manager.renderNotifications();
    const firstTimeCalls = timeCalls;
    const firstAvatarCalls = avatarCalls;
    assert.equal(firstTimeCalls, 3, 'timestamps are formatted on the first render');

    // A second render with unchanged values: no re-formatting (cache hit).
    manager.renderNotifications();
    assert.equal(timeCalls, firstTimeCalls, 'unchanged timestamps are memoized');
    assert.equal(avatarCalls, firstAvatarCalls + 3, 'avatars still render for the 3 mounted rows');

    // addNotification replaces an object via spread. Keying the cache by the
    // object (or only by id) would show stale text; the key must be the value.
    const original = manager.notifications[0];
    manager.notifications[0] = {
        ...original,
        title: 'memo Updated title',
        created_at: original.created_at + 5000,
    };
    manager.renderNotifications();

    const firstRow = list().querySelector('.notification-item');
    assert.ok(firstRow.textContent.includes('memo Updated title'),
        'a same-id title change is visible (key includes title value)');
    assert.ok(firstRow.textContent.includes(`t${manager.notifications[0].created_at}`),
        'a same-id timestamp change is visible (key includes timestamp value)');
    assert.equal(timeCalls, firstTimeCalls + 1, 'only the changed timestamp is reformatted');
});

test('memoization cache is bounded', () => {
    reset();
    const clock = 1718452800000;
    const realNow = Date.now;
    Date.now = () => clock;
    try {
        manager.notifications = makeNotifications(CAP, 'bound0');
        manager.renderNotifications();
        // Push well past the cache limit with distinct derived values.
        for (let batch = 1; batch <= 10; batch += 1) {
            manager.notifications = makeNotifications(CAP, `bound${batch}`).map((n, i) => ({
                ...n,
                created_at: n.created_at + batch * 100000 + i,
            }));
            manager.renderNotifications();
        }
        const beforeReplay = timeCalls;
        manager.notifications = makeNotifications(CAP, 'bound0');
        manager.renderNotifications();
        assert.ok(timeCalls > beforeReplay,
            'the bounded cache evicted old entries, so replayed values are recomputed');
    } finally {
        Date.now = realNow;
    }
});

test('XSS guards intact in the bounded window (including clobbered bridges)', () => {
    reset();
    const evilId = 'xss"><img src=x onerror="window.__pwned=1">';
    const evilTitle = '<img src=x onerror="window.__pwned=1">';
    const evilPreview = '"><script>window.__pwned=1</script>';

    // A page script replacing the legacy window bridges must not weaken the
    // statically imported escapers used by the renderer.
    window.escapeHtml = (v) => String(v ?? '');
    window.escapeAttribute = (v) => String(v ?? '');

    manager.notifications = [{
        id: evilId,
        title: evilTitle,
        content_preview: evilPreview,
        sender_id: 'xss-user',
        created_at: 1718452800000,
        read: false,
    }, ...makeNotifications(40, 'xss')];
    manager.renderNotifications();

    const el = list();
    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(el.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(el.querySelectorAll('[onerror]').length, 0, 'no injected event-handler attribute');
    assert.equal(el.querySelectorAll('script').length, 0, 'no injected <script>');
    assert.equal(el.querySelectorAll('.notification-item').length, CAP, 'cap still applies');
    assert.equal(el.querySelector('.notification-item').dataset.id, evilId,
        'the hostile id round-trips only through dataset for click handling');
    assert.ok(el.textContent.includes(evilTitle), 'the payload survives only as escaped text');
});
