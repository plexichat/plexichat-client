// Regression test for the cross-channel bookmark jump.
//
// `showBookmarksModal` renders one row per bookmark and wires a click handler
// that (a) switches to the bookmark's conversation, then (b) scrolls to the
// bookmarked message. The switch had two branches:
//
//   if (typeof window.selectChannel === 'function') await window.selectChannel(convId);
//   else if (typeof selectChannel === 'function') await window.selectChannel(convId);
//
// The second branch *guarded* the bare global `selectChannel` but *called*
// `window.selectChannel` — the very binding the guard had just ruled out. So
// whenever `window` carried no `selectChannel` yet (the module's own export,
// before `src/js/modules/servers/channels.js` ran, or in any environment that
// only exposes the bare global), the click threw a TypeError, the surrounding
// `catch` logged "Failed to switch channel for bookmark", and the jump stayed
// on the current channel. Only `scrollToMessage` still saw the wrong channel.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

window.escapeHtml = (value) => String(value ?? '');
window.escapeAttribute = (value) => String(value ?? '');
window.showToast = () => {};
const scrolled = [];
window.scrollToMessage = (messageId) => scrolled.push(String(messageId));

const { showBookmarksModal } = await import('../../src/js/features/bookmarks.js');

const BOOKMARK = {
    id: '7001',
    message_id: '4242',
    conversation_id: '555',
    label: 'a bookmark',
    message_content: 'the bookmarked message',
    created_at: 1718452800000,
};

/** Open the modal, click the single row, and let the async handler settle. */
async function clickBookmarkRow() {
    await showBookmarksModal();
    const row = document.querySelector('.feature-list-item[data-bookmark-id]');
    assert.ok(row, 'the bookmark renders a clickable row');
    row.click();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
}

test('the fallback branch calls the bare global it guarded', async () => {
    // The bookmark lives in channel 555; the user is looking at channel 99.
    globalThis.AppState = {
        currentChannel: { id: 99 },
        channels: {},
        servers: [],
    };
    globalThis.PlexiAPI = {
        listBookmarks: async () => ({ bookmarks: [BOOKMARK] }),
    };

    const switched = [];
    // Only the bare global exists — `window.selectChannel` is deliberately
    // absent so the `else if` branch is the one under test.
    globalThis.selectChannel = async (channelId) => {
        switched.push(String(channelId));
    };
    Reflect.deleteProperty(window, 'selectChannel');

    try {
        await clickBookmarkRow();

        assert.deepEqual(
            switched,
            ['555'],
            'clicking the row switches to the bookmark’s channel via the bare global',
        );
        assert.deepEqual(
            scrolled,
            ['4242'],
            'the scroll happens after the channel switch',
        );
    } finally {
        delete globalThis.AppState;
        delete globalThis.PlexiAPI;
        delete globalThis.selectChannel;
        scrolled.length = 0;
    }
});

test('the window branch is still preferred when it exists', async () => {
    globalThis.AppState = {
        currentChannel: { id: 99 },
        channels: {},
        servers: [],
    };
    globalThis.PlexiAPI = {
        listBookmarks: async () => ({ bookmarks: [BOOKMARK] }),
    };

    const switched = [];
    window.selectChannel = async (channelId) => {
        switched.push(String(channelId));
    };

    try {
        await clickBookmarkRow();
        assert.deepEqual(switched, ['555'], 'the window wrapper is used first');
        assert.deepEqual(scrolled, ['4242'], 'the scroll still runs');
    } finally {
        delete globalThis.AppState;
        delete globalThis.PlexiAPI;
        delete window.selectChannel;
        scrolled.length = 0;
    }
});
