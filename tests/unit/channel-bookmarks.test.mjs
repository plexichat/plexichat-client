// Channel shortcuts ("bookmark a channel") sidebar section.
//
// Covers the contracts the UI owns: stored order is preserved, the empty
// state is honest, unread badges mirror the shared counter map, the remove
// button drops only its own row, and activating a row navigates through the
// existing server/channel switch path (switching servers first when the
// shortcut lives elsewhere).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
window.showToast = () => {};

const MODULE_URL = '../../src/js/features/channel-bookmarks.js';
let instance = 0;

/** Import a fresh module instance so per-module state never leaks between tests. */
async function freshModule() {
    instance += 1;
    return import(`${MODULE_URL}?test=${instance}`);
}

function tick() {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function mountContainer() {
    document.body.innerHTML = '<div id="channel-shortcuts"></div>';
}

const GENERAL = {
    channel_id: '111',
    name: 'general',
    channel_type: 'text',
    server_id: '900',
    server_name: 'Test Server',
    position: 0,
};
const RANDOM = {
    channel_id: '222',
    name: 'random',
    channel_type: 'voice',
    server_id: '900',
    server_name: 'Test Server',
    position: 1,
};

test('load renders rows in the stored order with names and server', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: null };
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [GENERAL, RANDOM] }),
    };

    await mod.loadChannelBookmarks();

    const rows = document.querySelectorAll('.channel-shortcut-item');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].dataset.channelId, '111');
    assert.equal(rows[0].querySelector('.channel-shortcut-name').textContent, 'general');
    assert.equal(rows[0].querySelector('.channel-shortcut-server').textContent, 'Test Server');
    assert.equal(rows[1].dataset.channelId, '222');
    assert.equal(rows[1].getAttribute('role'), 'button');
    assert.equal(rows[1].getAttribute('tabindex'), '0');
});

test('empty list renders the empty state', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: null };
    globalThis.PlexiAPI = { listChannelBookmarks: async () => ({ bookmarks: [] }) };

    await mod.loadChannelBookmarks();

    const empty = document.querySelector('.channel-shortcuts-empty');
    assert.ok(empty);
    assert.match(empty.textContent, /No shortcuts yet/);
    assert.equal(document.querySelectorAll('.channel-shortcut-item').length, 0);
});

test('clicking a shortcut in the current server switches channel only', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: { id: '900' } };
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [GENERAL] }),
    };
    const switched = [];
    const serverSwitches = [];
    window.selectChannel = async (channelId) => { switched.push(String(channelId)); };
    window.selectServer = async (serverId) => { serverSwitches.push(String(serverId)); };

    await mod.loadChannelBookmarks();
    document.querySelector('.channel-shortcut-item').click();
    await tick();

    assert.deepEqual(switched, ['111']);
    assert.deepEqual(serverSwitches, []);
    delete window.selectChannel;
    delete window.selectServer;
});

test('clicking a shortcut from another server switches server first', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: { id: '1234' } };
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [GENERAL] }),
    };
    const order = [];
    window.selectServer = async (serverId) => { order.push(`server:${serverId}`); };
    window.selectChannel = async (channelId) => { order.push(`channel:${channelId}`); };

    await mod.loadChannelBookmarks();
    document.querySelector('.channel-shortcut-item').click();
    await tick();

    assert.deepEqual(order, ['server:900', 'channel:111']);
    delete window.selectChannel;
    delete window.selectServer;
});

test('Enter activates a focused shortcut row', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: { id: '900' } };
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [GENERAL] }),
    };
    const switched = [];
    window.selectChannel = async (channelId) => { switched.push(String(channelId)); };

    await mod.loadChannelBookmarks();
    const row = document.querySelector('.channel-shortcut-item');
    row.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick();

    assert.deepEqual(switched, ['111']);
    delete window.selectChannel;
});

test('unread badges mirror AppState counts and disappear when read', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: { 111: 4 }, currentServer: { id: '900' } };
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [GENERAL] }),
    };

    await mod.loadChannelBookmarks();
    let badge = document.querySelector('.channel-shortcut-item .unread-count-badge');
    assert.equal(badge.textContent, '4');
    assert.match(
        document.querySelector('.channel-shortcut-item').getAttribute('aria-label'),
        /4 unread messages/,
    );

    globalThis.AppState.unreadCounts = {};
    mod.updateChannelShortcutUnreadBadges();
    badge = document.querySelector('.channel-shortcut-item .unread-count-badge');
    assert.equal(badge, null);
});

test('toggle adds then removes the same channel', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: { id: '900' } };
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [] }),
        addChannelBookmark: async () => ({ bookmark: { ...GENERAL } }),
        removeChannelBookmark: async () => ({ removed: true }),
    };

    await mod.loadChannelBookmarks();
    await mod.toggleChannelBookmark({ id: '111', name: 'general' });
    assert.equal(mod.isChannelBookmarked('111'), true);
    assert.equal(document.querySelectorAll('.channel-shortcut-item').length, 1);

    await mod.toggleChannelBookmark({ id: '111', name: 'general' });
    assert.equal(mod.isChannelBookmarked('111'), false);
    assert.equal(document.querySelectorAll('.channel-shortcut-item').length, 0);
});

test('remove button deletes only its own row through the API', async () => {
    const mod = await freshModule();
    mountContainer();
    globalThis.AppState = { unreadCounts: {}, currentServer: { id: '900' } };
    const removed = [];
    globalThis.PlexiAPI = {
        listChannelBookmarks: async () => ({ bookmarks: [GENERAL, RANDOM] }),
        removeChannelBookmark: async (channelId) => {
            removed.push(String(channelId));
            return { removed: true };
        },
    };

    await mod.loadChannelBookmarks();
    document.querySelector('.channel-shortcut-item[data-channel-id="111"] .channel-shortcut-remove').click();
    await tick();

    assert.deepEqual(removed, ['111']);
    const rows = document.querySelectorAll('.channel-shortcut-item');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].dataset.channelId, '222');
});
