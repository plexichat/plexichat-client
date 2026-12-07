// Usability/a11y regression: a channel row is a keyboard tab stop
// (role="button", tabindex="0") and its actions menu (Edit Channel, Create
// Invite, Slowmode, Mark as Read/Unread, Export Transcript, Delete Channel) is
// wired to `contextmenu` only. Its keydown handler covers Enter/Space (which
// switch channel), so keyboard and screen-reader users have no Shift+F10 /
// ContextMenu-key path to those actions. Assertions are scalar (attribute
// strings, captured coordinates, identity checks) so the test never deep-diffs
// a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = {
    currentServer: { id: 'srv1' },
    currentUser: { id: 'me' },
    currentChannel: null,
    unreadCounts: {},
};
globalThis.PlexiAPI = {};
window.MobileManager = null;

// Capture only scalar data from the channel menu invocation.
const calls = [];
globalThis.showChannelContextMenu = (e, channel) => {
    calls.push({ x: e.clientX, y: e.clientY, channelId: channel.id });
};

const { createChannelItem } = await import('../../src/js/modules/servers/channels.js');

function makeRow() {
    calls.length = 0;
    // Roving tabindex keeps only the active channel in the tab order; mark
    // this row active so the isolated row is keyboard-focusable.
    globalThis.AppState.currentChannel = { id: 'ch1' };
    const row = createChannelItem({ id: 'ch1', name: 'general', channel_type: 'text' });
    document.body.appendChild(row);
    row.getBoundingClientRect = () => ({
        left: 200, top: 300, width: 240, height: 36,
        right: 440, bottom: 336,
    });
    return row;
}

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('a channel row exposes a popup and opens its actions menu from the ContextMenu key', () => {
    const row = makeRow();
    assert.equal(row.getAttribute('tabindex'), '0', 'the row is a keyboard tab stop');
    assert.equal(row.getAttribute('aria-haspopup'), 'menu',
        'the row advertises that it opens a menu');

    row.focus();
    key(row, { key: 'ContextMenu' });

    assert.equal(calls.length, 1, 'ContextMenu key opens the channel actions menu');
    assert.equal(calls[0].channelId, 'ch1');
    assert.equal(calls[0].x, 216, 'menu anchored to the focused row (left + 16)');
    assert.equal(calls[0].y, 320, 'menu anchored to the focused row (top + min(height,20))');
});

test('Shift+F10 on a channel row also opens the actions menu', () => {
    const row = makeRow();
    row.focus();

    key(row, { key: 'F10', shiftKey: true });

    assert.equal(calls.length, 1, 'Shift+F10 opens the channel actions menu');
    assert.equal(calls[0].x, 216, 'menu anchored to the focused row (left + 16)');
    assert.equal(calls[0].y, 320, 'menu anchored to the focused row (top + min(height,20))');
});
