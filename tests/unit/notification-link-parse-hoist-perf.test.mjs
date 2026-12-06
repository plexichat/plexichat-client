// Scalar regression for the notification-list link-derivation hoist.
// loadNotifications() calls _channelFromLink / _messageFromLink for every
// server row; with inline RegExp literals N rows sharing one link did 2N
// derivations. The patterns are now hoisted and primitive results memoized.
// No happy-dom and no DOM deep-diff: only counters, strings and numbers.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser seams; set before the dynamic import (static imports are
// hoisted and would run the module before these exist).
globalThis.window = { PLEXICHAT_NOTIFICATIONS_READY: true };
globalThis.document = {
    addEventListener() {},
    getElementById() { return null; },
    querySelectorAll() { return []; },
};
globalThis.localStorage = { getItem() { return null; }, setItem() {} };
globalThis.AppState = { currentUser: { id: 'u-1' } };
globalThis.updateTotalUnreadBadge = () => {};
globalThis.formatTimestamp = () => '';
globalThis.renderAvatar = () => {};
globalThis.showToast = () => {};

const mod = await import('../../src/js/notifications.js');
const { notificationLinkStats, resetNotificationLinkStats } = mod;
const manager = globalThis.window.NotificationManager;

test('a notification-list load derives each distinct link once, not once per row', async () => {
    resetNotificationLinkStats();
    const link = '/channels/srv-1/chan-1/msg-1';
    const rows = Array.from({ length: 40 }, (_, i) => ({
        id: `srv-${i}`, type: 'mention', title: `N${i}`, content: 'hi',
        link, read: false, created_at: 1700000000000 + i,
    }));
    globalThis.PlexiAPI = {
        baseUrl: 'https://chat.example/api',
        async request() { return { notifications: rows }; },
    };
    manager.notifications = [];
    await manager.loadNotifications();

    assert.equal(manager.notifications.length, 40);
    assert.equal(notificationLinkStats.derivations, 2,
        '40 rows sharing one link cost two derivations (channel + message), not 80');
    for (const n of manager.notifications) {
        assert.equal(n.channel_id, 'chan-1');
        assert.equal(n.message_id, 'msg-1');
    }
    await manager.loadNotifications();
    assert.equal(notificationLinkStats.derivations, 2, 'a repeated identical load is all cache hits');
});

test('hoisted derivation is byte-identical to the original inline expressions', () => {
    resetNotificationLinkStats();
    const cases = [
        '/channels/s1/c1/m1',
        '/channels/s1/c1/m1/',
        '/channels/s1/c1/m1?x=1',
        '/channels/s1/c1/m1#frag',
        '/channels/s1/m2',
        '/channels/s1/c1',
        '/channels/s1/c1/m1/extra',
        'https://x.example/channels/s1/c1/m1',
        '',
        null,
        undefined,
    ];
    for (const link of cases) {
        let expectedChannel = null;
        if (link) {
            const m = link.match(/\/channels\/([^/]+)\/([^/]+)\/[^/]+\/?$/);
            if (m) expectedChannel = m[2];
        }
        let expectedMessage = null;
        if (link) {
            const parts = String(link).split(/[?#]/)[0].split('/').filter(Boolean);
            if (parts.length === 4 && parts[0] === 'channels') expectedMessage = parts[3];
        }
        assert.equal(manager._channelFromLink(link), expectedChannel, `channel for ${String(link)}`);
        assert.equal(manager._messageFromLink(link), expectedMessage, `message for ${String(link)}`);
    }
});

test('link memo is bounded and non-string inputs bypass it', () => {
    resetNotificationLinkStats();
    const cap = 256; // LINK_DERIVATION_CACHE_LIMIT in src/js/notifications.js
    for (let i = 0; i < cap + 5; i += 1) {
        manager._channelFromLink(`/channels/s/c${i}/m${i}`);
        manager._messageFromLink(`/channels/s/c${i}/m${i}`);
    }
    const after = notificationLinkStats.derivations;
    assert.equal(after, (cap + 5) * 2, 'one derivation per distinct link per kind');
    manager._channelFromLink('/channels/s/c0/m0');
    manager._messageFromLink('/channels/s/c0/m0');
    assert.equal(notificationLinkStats.derivations, after + 2, 'evicted oldest link is recomputed');
    manager._channelFromLink(`/channels/s/c${cap + 4}/m${cap + 4}`);
    manager._messageFromLink(`/channels/s/c${cap + 4}/m${cap + 4}`);
    assert.equal(notificationLinkStats.derivations, after + 2, 'most recent link stays cached');

    const before = notificationLinkStats.derivations;
    const exotic = { toString: () => '/channels/s/cX/mX' };
    assert.equal(manager._messageFromLink(exotic), 'mX');
    assert.equal(manager._messageFromLink(exotic), 'mX');
    assert.equal(notificationLinkStats.derivations, before + 2,
        'exotic toString inputs are never cached (original semantics preserved)');
});
