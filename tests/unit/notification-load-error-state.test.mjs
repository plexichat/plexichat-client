/**
 * UX regression: a failed notifications fetch must not be presented as the
 * "No notifications yet" empty state. The error state must say the load
 * failed, expose a retry action, and clear aria-busy when the request settles.
 *
 * Assertions stay scalar/attribute (text, counts, attributes): happy-dom DOM
 * deep-diff of whole trees OOMs in this workspace.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

globalThis.formatTimestamp = () => 't0';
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
    el.removeAttribute('aria-busy');
    manager.notifications = [];
    manager.unreadCount = 0;
    manager._loadFailed = false;
    manager._loading = null;
    manager._lastCount = 0;
}

function setApi(request) {
    const api = { baseUrl: 'https://api.example', request };
    globalThis.PlexiAPI = api;
    window.PlexiAPI = api;
}

test('a rejected notification fetch renders a retryable error, not the empty state', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; throw new Error('offline'); });

    await manager.loadNotifications();

    const el = list();
    assert.equal(calls, 1, 'the loader actually attempted the request');
    assert.equal(
        String(el.textContent).includes('Could not load notifications'), true,
        `expected an error message, got ${JSON.stringify(String(el.textContent))}`,
    );
    assert.equal(
        String(el.textContent).includes('No notifications yet'), false,
        'a failed fetch must never be presented as an empty inbox',
    );
    assert.equal(el.querySelector('[role="alert"]') !== null, true, 'error is an alert region');
    const retry = el.querySelector('.notification-retry');
    assert.ok(retry, 'retry action is present');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading notifications');
    assert.equal(el.getAttribute('aria-busy'), null, 'busy cleared when the request settles');

    retry.click();
    await manager._loading;
    assert.equal(calls, 2, 'retry re-issues the request');
});

test('a later successful load replaces the error with the honest empty state', async () => {
    reset();
    let fail = true;
    setApi(async () => {
        if (fail) throw new Error('offline');
        return { notifications: [], total_unread: 0 };
    });

    await manager.loadNotifications();
    assert.equal(String(list().textContent).includes('Could not load notifications'), true);

    fail = false;
    await manager.loadNotifications();

    const el = list();
    assert.equal(
        String(el.textContent).includes('No notifications yet'), true,
        'a successful empty response shows the real empty state',
    );
    assert.equal(String(el.textContent).includes('Could not load notifications'), false);
    assert.equal(el.querySelector('.notification-retry'), null, 'no retry button on an honest empty state');
});
