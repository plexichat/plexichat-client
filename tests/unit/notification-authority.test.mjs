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

function reset() {
    manager.notifications = [];
    manager.unreadCount = 0;
    manager._initialized = false;
    localStorage.clear();
}

test('server notification events are normalized and deduplicated', () => {
    reset();
    manager.addServerNotification({
        id: '9001',
        title: 'You were mentioned',
        content: 'hello',
        link: '/channels/123456789012345678/987654321098765432/111',
        created_at: 10
    });
    manager.addServerNotification({ id: '9001', title: 'updated', read: true });

    assert.equal(manager.notifications.length, 1);
    assert.equal(manager.notifications[0].id, 'srv-9001');
    assert.equal(manager.notifications[0].read, true);
    assert.equal(manager.notifications[0].channel_id, '987654321098765432');
});

test('ordinary messages do not create client-invented notifications', async () => {
    reset();
    const dispatch = await import('../../src/js/websocket-dispatch.js');
    globalThis.handleNewMessage = () => {};
    globalThis.markServerActivity = () => {};
    globalThis.AppState.currentChannel = null;
    dispatch.handleGatewayDispatch(window.WebSocketManager || {}, 'MESSAGE_CREATE', {
        id: 'message-1',
        author_id: '2',
        channel_id: '987654321098765432',
        content: 'ordinary message'
    });
    assert.equal(manager.notifications.length, 0);
});
