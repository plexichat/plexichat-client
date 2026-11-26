// Usability/a11y regression: the friend row is a keyboard tab stop (Enter /
// Space opens the DM), but its actions menu -- Message, View Profile, Remove
// Friend, Block, Report User -- was wired to `contextmenu` only. Keyboard and
// screen-reader users had no Shift+F10 / ContextMenu-key path to those actions.
// Assertions are scalar (attribute strings, captured coordinates, labels) so
// the test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.requestAnimationFrame = (cb) => { cb(); return null; };

window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => {};
globalThis.getAvatarColor = () => '#000';
globalThis.getAvatarInitials = (n) => String(n).charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.getCachedRelationships = async () => [];
globalThis.cacheRelationships = async () => {};
globalThis.AppState = {
    relationships: [],
    dmChannels: [],
    currentUser: { id: 'me', username: 'Me' },
    currentServer: null,
    currentChannel: { channel_type: 'text' },
};
globalThis.PlexiAPI = { getRelationships: async () => [] };

// Capture only scalar data from the menu show call.
const calls = [];
globalThis.ContextMenu = {
    show(x, y, items) {
        calls.push({ x, y, labels: items.map((i) => i.label) });
    },
};

const { createFriendItem } = await import('../../src/js/friends/lists/friends.js');

function makeRow() {
    calls.length = 0;
    const rel = {
        user_id: 'u-1', username: 'Ada', status: 'friend',
        presence: { status: 'online' },
    };
    const row = createFriendItem(rel);
    document.body.appendChild(row);
    row.getBoundingClientRect = () => ({
        left: 120, top: 200, width: 240, height: 48,
        right: 360, bottom: 248,
    });
    return row;
}

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('a friend row exposes a popup and opens its actions menu from the ContextMenu key', () => {
    const row = makeRow();
    assert.equal(row.getAttribute('tabindex'), '0', 'the row is a keyboard tab stop');
    assert.equal(row.getAttribute('aria-haspopup'), 'menu',
        'the row advertises that it opens a menu');

    row.focus();
    key(row, { key: 'ContextMenu' });

    assert.equal(calls.length, 1, 'ContextMenu key opens the friend actions menu');
    assert.equal(calls[0].x, 136, 'menu anchored to the focused row (left + 16)');
    assert.equal(calls[0].y, 220, 'menu anchored to the focused row (top + min(height,20))');
    assert.equal(calls[0].labels.includes('Block'), true, 'destructive actions are reachable');
    assert.equal(calls[0].labels.includes('Report User'), true, 'report action is reachable');
});

test('Shift+F10 on a friend row also opens the actions menu', () => {
    const row = makeRow();
    row.focus();

    key(row, { key: 'F10', shiftKey: true });

    assert.equal(calls.length, 1, 'Shift+F10 opens the friend actions menu');
});
