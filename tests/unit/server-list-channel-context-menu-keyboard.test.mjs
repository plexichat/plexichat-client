// Keyboard access to the channel actions menu in the RUNTIME channel rail.
//
// The live sidebar renderer is parts/server-list.js (window.renderChannelList
// is published there). Its rows are role="button" tab stops whose actions menu
// (Edit Channel, Create Invite, Slowmode, Mark as Read, Export Transcript,
// Delete Channel) was wired to `contextmenu` only, so keyboard and
// screen-reader users had no Shift+F10 / ContextMenu-key path to it. The
// legacy modules/servers/channels.js renderer already handled this, which is
// why a test against that copy passed while the shipped UI stayed broken.
//
// Happy-dom harness mirrors channel-mute-badge-repaint.test.mjs; assertions
// are scalar/attribute only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = globalThis;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.history = { pushState() {} };

globalThis.PlexiAPI = {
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

// Capture only scalar data from the channel menu invocation.
const calls = [];
globalThis.showChannelContextMenu = (e, channel) => {
    calls.push({ x: e.clientX, y: e.clientY, channelId: channel.id });
};

// Prime the server parts graph through the menu module, mirroring the app's
// own entry order (server-list.js first would hit the serverActivity TDZ cycle).
await import('../../src/js/modules/servers/parts/server-channels-menus.js');
const { createChannelItem } = await import(
    '../../src/js/modules/servers/parts/server-list.js'
);

function makeRow() {
    calls.length = 0;
    const row = createChannelItem({ id: 'ch1', name: 'general', channel_type: 'text' });
    document.body.appendChild(row);
    row.getBoundingClientRect = () => ({
        left: 200, top: 300, width: 240, height: 36,
        right: 440, bottom: 336,
    });
    return row;
}

function key(target, init) {
    target.dispatchEvent(new win.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('the runtime channel row advertises its actions menu', () => {
    const row = makeRow();
    assert.equal(row.getAttribute('role'), 'button');
    assert.equal(row.getAttribute('aria-haspopup'), 'menu',
        'the row advertises that it opens a menu');
});

test('ContextMenu key opens the channel actions menu anchored to the row', () => {
    const row = makeRow();
    key(row, { key: 'ContextMenu' });

    assert.equal(calls.length, 1, 'ContextMenu key opens the channel actions menu');
    assert.equal(calls[0].channelId, 'ch1');
    assert.equal(calls[0].x, 216, 'menu anchored to the focused row (left + 16)');
    assert.equal(calls[0].y, 320, 'menu anchored to the focused row (top + min(height,20))');
});

test('Shift+F10 opens the channel actions menu anchored to the row', () => {
    const row = makeRow();
    key(row, { key: 'F10', shiftKey: true });

    assert.equal(calls.length, 1, 'Shift+F10 opens the channel actions menu');
    assert.equal(calls[0].channelId, 'ch1');
    assert.equal(calls[0].x, 216);
    assert.equal(calls[0].y, 320);
});

test('plain F10 and other keys do not open the menu', () => {
    const row = makeRow();
    key(row, { key: 'F10' });
    key(row, { key: 'ArrowDown' });

    assert.equal(calls.length, 0);
});
