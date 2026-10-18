// Push-notification deep links with stringified snowflake ids.
//
// The server now stringifies the push payload (and the gateway backstop
// stringifies NOTIFICATION_CREATE), so the client must navigate using exact
// decimal strings without coercing them through Number. This drives the
// push/WS payload shape through the real addServerNotification +
// _navigateFromNotification seam and asserts the ids reach selectChannel /
// scrollToMessage verbatim, including a value above 2**53.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.Notification = class {};
globalThis.AppState = { unreadCounts: {}, currentUser: { id: '1' } };
globalThis.escapeHtml = (value) => String(value ?? '');
globalThis.formatTimestamp = () => '';
globalThis.updateTotalUnreadBadge = () => {};
globalThis.showToast = () => {};
globalThis.renderAvatar = () => {};

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;

// First integer a JS Number cannot represent exactly.
const BIG = '9007199254740993';

function reset() {
    manager.notifications = [];
    manager.unreadCount = 0;
    manager._initialized = false;
    localStorage.clear();
}

function spyNavigation() {
    const navigated = { channel: null, scrolled: null };
    window.selectChannel = async (channelId) => { navigated.channel = channelId; };
    window.scrollToMessage = (messageId) => { navigated.scrolled = messageId; };
    return navigated;
}

test('push payload string ids survive into the stored notification', () => {
    reset();
    // Shape produced by NotificationManager.prepare_push_payload.
    manager.addServerNotification({
        id: BIG,
        type: 'mention',
        title: 'Someone mentioned you',
        content_preview: 'hi',
        notification_id: BIG,
        message_id: BIG,
        conversation_id: BIG,
        server_id: BIG,
        channel_id: BIG,
        thread_id: BIG,
        mention_type: 'user',
        read: false,
        created_at: 1700000000000,
    });

    const stored = manager.notifications[0];
    assert.equal(stored.channel_id, BIG);
    assert.equal(stored.message_id, BIG);
    assert.equal(typeof stored.channel_id, 'string');
});

test('a push/WS notification deep-links with exact string ids', async () => {
    reset();
    const navigated = spyNavigation();
    manager.addServerNotification({
        id: BIG,
        title: 'You were mentioned',
        content: 'hi',
        // The gateway NOTIFICATION_CREATE shape carries the link, not the ids.
        link: `/channels/${BIG}/${BIG}/${BIG}`,
        created_at: 1700000000000,
    });

    const ok = manager._navigateFromNotification(manager.notifications[0]);
    assert.equal(ok, true);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    assert.equal(navigated.channel, BIG);
    assert.equal(navigated.scrolled, BIG);
});

test('a channel-less server link does not navigate to a bogus channel', async () => {
    reset();
    const navigated = spyNavigation();
    manager.addServerNotification({
        id: BIG,
        title: 'Notification',
        content: 'hi',
        // Server emits this when it has a server but no channel: the second
        // segment is the message, so it must NOT be treated as a channel.
        link: `/channels/${BIG}/${BIG}`,
        created_at: 1700000000000,
    });

    const ok = manager._navigateFromNotification(manager.notifications[0]);
    assert.equal(ok, false, 'no channel is derivable from a channel-less link');
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    assert.equal(navigated.channel, null);
    assert.equal(navigated.scrolled, null);
});
