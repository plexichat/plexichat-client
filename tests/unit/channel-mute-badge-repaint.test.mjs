// Muting a channel from its actions menu must repaint the sidebar row: the
// bell badge and the row's "muted" accessible name are the only feedback that
// the notification setting took effect. setChannelMute() re-renders through
// the `renderChannelList` global, but the runtime channel renderer
// (parts/server-list.js) never published it -- only the legacy
// modules/servers/channels.js did -- so the row stayed stale until an
// unrelated reload. The harness aliases window to the global object the way a
// browser does, so the app's window.* bridges are the bare globals its call
// sites resolve. Assertions are scalar/attribute only: no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = globalThis;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.history = { pushState() {} };

let muteResponse = { muted: true, muted_until: null };
globalThis.PlexiAPI = {
    request: async () => ({ channel_id: 'c1', ...muteResponse }),
    getServerChannels: async () => [],
    getMyPermissions: async () => ({}),
    acknowledgeMessages: async () => ({}),
    getAllUnreadCounts: async () => ({ unread_counts: {} }),
};
window.showToast = () => {};
window.hasPermission = () => false;
window.MobileManager = { updateActiveNav() {} };
window.NotificationManager = {
    isChannelMuted: () => false,
    getChannelMutedUntil: () => null,
    syncChannelMute: () => {},
};
window.ContextMenu = { show: () => {} };

globalThis.AppState = {
    currentUser: { id: 'user-1' },
    currentServer: { id: 'srv1' },
    currentChannel: null,
    channels: { srv1: [] },
    messages: {},
    unreadCounts: {},
};

// Prime the server parts graph through the menu module: importing
// server-list.js first hits the pre-existing server-list <->
// server-unread-create cycle while `serverActivity` is still in its temporal
// dead zone. The app's own entry order avoids that; this mirrors it.
await import('../../src/js/modules/servers/parts/server-channels-menus.js');
const { renderChannelList } = await import(
    '../../src/js/modules/servers/parts/server-list.js'
);
await import('../../src/js/channels.js');

function row() {
    return document.querySelector('.channel-item');
}

test('a successful mute repaints the row badge and accessible name', async () => {
    const channel = { id: 'c1', server_id: 'srv1', name: 'general', channel_type: 'text' };
    globalThis.AppState.channels.srv1 = [channel];
    document.body.innerHTML = '<div id="channel-list"></div>';
    renderChannelList('srv1');

    assert.equal(document.querySelectorAll('.channel-item').length, 1);
    assert.equal(document.querySelector('.channel-muted-badge'), null);
    assert.doesNotMatch(row().getAttribute('aria-label'), /muted/);

    muteResponse = { muted: true, muted_until: null };
    await window.setChannelMute(channel, true, 60);

    assert.equal(channel.notification_muted, true);
    assert.ok(document.querySelector('.channel-muted-badge'), 'mute badge is repainted');
    assert.match(row().getAttribute('aria-label'), /muted/);
});

test('a successful unmute repaints the badge away', async () => {
    const channel = globalThis.AppState.channels.srv1[0];

    muteResponse = { muted: false, muted_until: null };
    await window.setChannelMute(channel, false, 0);

    assert.equal(channel.notification_muted, false);
    assert.equal(document.querySelector('.channel-muted-badge'), null);
    assert.doesNotMatch(row().getAttribute('aria-label'), /muted/);
});
