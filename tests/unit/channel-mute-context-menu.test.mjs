// "Mute channel for…" context-menu flow against the notification-settings
// API. Happy-dom harness mirrors channels-context-menu.dom.test.mjs;
// assertions are scalar/attribute only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;

await import('../../src/js/channels.js');

const toasts = [];
const menus = [];
const requests = [];
const renders = [];
const syncs = [];
let requestResult = null;

globalThis.showToast = (message, type) => toasts.push({ message: String(message), type });
window.showToast = globalThis.showToast;
globalThis.renderChannelList = (serverId) => renders.push(String(serverId));
globalThis.NotificationManager = {
    isChannelMuted: () => false,
    getChannelMutedUntil: () => null,
    syncChannelMute: (id, muted, until) => syncs.push([String(id), muted, until]),
};
window.NotificationManager = globalThis.NotificationManager;
globalThis.ContextMenu = {
    show: (_x, _y, captured) => menus.push(captured),
};
globalThis.PlexiAPI = {
    request: async (method, endpoint, body) => {
        requests.push({ method, endpoint, body });
        return requestResult;
    },
    markUnread: async () => ({ success: true, unread_count: 1 }),
    acknowledgeMessages: async () => ({ success: true }),
};

function freshChannel(overrides = {}) {
    return { id: '9001', server_id: '555', name: 'general', channel_type: 'text', ...overrides };
}

function harness(channel) {
    menus.length = 0;
    requests.length = 0;
    renders.length = 0;
    syncs.length = 0;
    toasts.length = 0;
    globalThis.AppState = {
        unreadCounts: {},
        channels: { '555': [channel] },
        currentServer: { id: '555' },
        currentChannel: null,
    };
    return channel;
}

async function flush() {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function openMenu(channel) {
    window.showChannelContextMenu({ clientX: 5, clientY: 6, preventDefault() {} }, channel);
    return menus[menus.length - 1];
}

function itemByLabel(items, label) {
    const item = items.find((entry) => entry.label === label);
    assert.ok(item, `context menu is missing "${label}" (got: ${items.map((i) => i.label)})`);
    return item;
}

test('Mute channel for… opens the closed duration set and PUTs the choice', async () => {
    const until = Date.now() + 3600000;
    requestResult = { channel_id: '9001', muted: true, muted_until: until, level: 'muted' };
    const channel = harness(freshChannel());

    const first = openMenu(channel);
    itemByLabel(first, 'Mute channel for…').handler();

    const durations = menus[menus.length - 1];
    for (const label of [
        'Mute channel for 15 minutes',
        'Mute channel for 1 hour',
        'Mute channel for 8 hours',
        'Mute channel for 24 hours',
        'Mute channel until unmuted',
    ]) {
        itemByLabel(durations, label);
    }

    itemByLabel(durations, 'Mute channel for 1 hour').handler();
    await flush();

    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'PUT');
    assert.equal(
        requests[0].endpoint,
        '/users/@me/notification-settings/channels/9001/mute',
    );
    assert.deepEqual(requests[0].body, { muted: true, duration_minutes: 60 });
    assert.equal(channel.notification_muted, true);
    assert.equal(channel.notification_muted_until, until);
    assert.deepEqual(syncs, [['9001', true, until]]);
    assert.deepEqual(renders, ['555'], 'channel list repaints without a reload');
    assert.equal(
        toasts.some((t) => t.type === 'success' && t.message.includes('1 hour')),
        true,
    );
});

test('a muted channel menu offers Unmute, which clears the server override', async () => {
    requestResult = { channel_id: '9001', muted: false, muted_until: null, level: 'all' };
    const channel = harness(
        freshChannel({ notification_muted: true, notification_muted_until: Date.now() + 60000 }),
    );

    const first = openMenu(channel);
    itemByLabel(first, 'Unmute channel').handler();
    await flush();

    assert.deepEqual(requests[0].body, { muted: false });
    assert.equal(channel.notification_muted, false);
    assert.equal(channel.notification_muted_until, null);
    assert.deepEqual(syncs, [['9001', false, null]]);
    assert.equal(
        toasts.some((t) => t.type === 'success' && t.message.includes('unmuted')),
        true,
    );
});

test('an unmuted channel menu lists no Unmute item', () => {
    const channel = harness(freshChannel());
    const first = openMenu(channel);
    assert.equal(first.some((entry) => entry.label === 'Unmute channel'), false);
});

test('a failed mute request leaves the channel state unchanged', async () => {
    requestResult = { error: { code: 403, message: 'Access denied' } };
    const channel = harness(freshChannel());

    const first = openMenu(channel);
    itemByLabel(first, 'Mute channel for…').handler();
    itemByLabel(menus[menus.length - 1], 'Mute channel for 15 minutes').handler();
    await flush();

    assert.notEqual(channel.notification_muted, true);
    assert.deepEqual(renders, []);
    assert.equal(toasts.some((t) => t.type === 'error'), true);
});
