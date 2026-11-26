// Browser notification creation was unbounded. Every call to
// showBrowserNotification() allocated a fresh `new Notification()` object plus
// a 5-second close timer, and the browser's `tag`/`renotify` options are only
// presentation hints — they do not stop those JS objects/timers from being
// created. A replayed gateway frame (same tag) therefore stacked duplicate OS
// alerts, and a flood of distinct tags grew the set of live notifications and
// timers without limit (resource exhaustion + notification spam).
//
// The fix keeps one live notification per tag and caps the total, closing the
// previous entry for that tag and evicting the oldest entry at the cap.
// These tests drive the real showBrowserNotification() seam and assert on the
// number of live Notification instances (a boolean fact about the API usage),
// not on internal implementation details.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Counting fake: each construction is one real call to the Notification API,
// and `live` is how many notifications the page currently has open (each with
// a pending close timer). close() is idempotent like the browser's.
class FakeNotification {
    static constructed = 0;
    static live = 0;
    static permission = 'granted';

    constructor(title, options) {
        FakeNotification.constructed += 1;
        FakeNotification.live += 1;
        this.title = title;
        this.options = options;
        this.closed = false;
    }
    close() {
        if (!this.closed) {
            this.closed = true;
            FakeNotification.live -= 1;
        }
    }
}

window.Notification = FakeNotification;
globalThis.Notification = FakeNotification;
globalThis.AppState = { unreadCounts: {}, currentUser: { id: '1' } };
globalThis.escapeHtml = (value) => String(value ?? '');
globalThis.formatTimestamp = () => '';
globalThis.updateTotalUnreadBadge = () => {};
globalThis.showToast = () => {};
globalThis.renderAvatar = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

function arm() {
    FakeNotification.constructed = 0;
    FakeNotification.live = 0;
    manager.browserEnabled = true;
    // Notifications are suppressed while the window is focused; make the
    // guard pass so the creation path under test actually runs.
    window.document.hasFocus = () => false;
}

function releaseAll() {
    // Cancel outstanding 5s timers so node --test does not wait on them.
    if (manager._activeBrowserNotifications) {
        for (const key of [...manager._activeBrowserNotifications.keys()]) {
            manager._closeBrowserNotification(key);
        }
    }
}

test('a replay with the same tag replaces the existing browser notification', () => {
    arm();
    manager.showBrowserNotification('first', 'body', null, 'friend-7');
    manager.showBrowserNotification('replay', 'body', null, 'friend-7');

    const live = FakeNotification.live;
    const tracked = manager._activeBrowserNotifications?.size;
    const constructed = FakeNotification.constructed;
    releaseAll();

    assert.equal(constructed === 2, true, 'both frames reached the Notification API');
    assert.equal(live === 1, true, 'only one notification with that tag stays live');
    assert.equal(tracked === 1, true, 'the tag maps to a single tracked entry');
});

test('a flood of distinct tags cannot grow live notifications past the cap', () => {
    arm();
    // Fallback keeps the loop meaningful even against unfixed code, where the
    // manager has no cap field at all.
    const cap = manager._maxActiveBrowserNotifications ?? 10;
    for (let i = 0; i < cap * 3; i += 1) {
        manager.showBrowserNotification('title', 'body', null, `flood-${i}`);
    }

    const live = FakeNotification.live;
    const tracked = manager._activeBrowserNotifications?.size;
    const constructed = FakeNotification.constructed;
    releaseAll();

    assert.equal(constructed > cap, true, 'the flood really called the API many times');
    assert.equal(live <= cap, true, 'live notifications are bounded by the cap');
    assert.equal(tracked <= cap, true, 'tracked entries (and timers) are bounded by the cap');
    assert.equal(FakeNotification.live === 0, true, 'release closes every tracked notification');
});

test('a notification without a tag is still bounded by the cap', () => {
    arm();
    const cap = manager._maxActiveBrowserNotifications ?? 10;
    for (let i = 0; i < cap * 2; i += 1) {
        manager.showBrowserNotification('title', 'body');
    }

    const live = FakeNotification.live;
    const tracked = manager._activeBrowserNotifications?.size;
    releaseAll();

    assert.equal(live <= cap, true, 'untagged notifications are bounded too');
    assert.equal(tracked <= cap, true, 'untagged entries are bounded too');
});
