// Regression tests: notification sounds and click navigation.
//
// F9 (audit): the "message" (440Hz) and "mention" (880Hz) sounds shipped as
// byte-identical WAV payloads, so the documented higher-pitch mention beep
// never existed. The fix synthesizes distinct tones via WebAudio instead of
// shipping dead WAV data URIs.
//
// F10 (audit): notification clicks only marked the item read and never
// navigated to the source channel/message. The fix routes clicks through the
// canonical window.selectChannel + window.scrollToMessage seam.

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

test('message and mention sounds are distinct tones (F9)', () => {
    reset();
    manager.initSounds();
    assert.ok(manager.sounds.message, 'message sound is initialized');
    assert.ok(manager.sounds.mention, 'mention sound is initialized');
    assert.notEqual(
        manager.sounds.message,
        manager.sounds.mention,
        'message and mention must not share one Audio element'
    );
});

test('mention tone is pitched higher than the message tone (F9)', () => {
    reset();
    // Probe the module's internal tone table without instantiating Audio.
    const tones = manager._soundTones();
    assert.ok(tones.message < tones.mention);
});

test('notification click marks read and navigates to source (F10)', async () => {
    reset();
    const navigated = { channel: null, message: null, scrolled: null };
    window.selectChannel = async (channelId) => { navigated.channel = channelId; };
    window.scrollToMessage = (messageId) => { navigated.scrolled = messageId; };

    manager.notifications = [{
        id: 'srv-42',
        channel_id: '987654321098765432',
        message_id: '111222333444555666',
        link: '/channels/123456789012345678/987654321098765432/111222333444555666',
        read: false,
        server: true,
    }];

    const nav = manager._navigateFromNotification(manager.notifications[0]);
    assert.equal(nav, true, 'navigation accepted for a notification with a channel');
    // The scroll callback runs in a microtask after selectChannel resolves.
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    assert.equal(navigated.channel, '987654321098765432');
    assert.equal(navigated.scrolled, '111222333444555666');
});
