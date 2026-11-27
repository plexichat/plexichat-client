// A11y regression: the "Add Friend" row in the friends sidebar is a clickable
// <div> that used to be wired only through a click handler. Keyboard and
// screen-reader users had no way to activate it. The row is now a labelled
// button in the Tab order, and Enter / Space run through the same
// window.openModal('add-friend-modal') path as a pointer click. The modal's
// existing focus handling restores focus to its opener on close, so keyboard
// focus is never stranded. Assertions are scalar (attribute strings, captured
// ids, focus identity) — no happy-dom DOM deep diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const JS_PATH = new URL('../../src/js/friends/index.js', import.meta.url);

test('Add Friend row source is a labelled keyboard button', async () => {
    const source = await readFile(JS_PATH, 'utf8');
    const start = source.indexOf("const addFriendBtn = document.createElement('div');");
    const end = source.indexOf('list.appendChild(addFriendBtn);', start);
    assert.ok(start >= 0 && end > start, 'Add Friend button builder block is present');
    const block = source.slice(start, end);
    assert.match(block, /setAttribute\(\s*['"]role['"]\s*,\s*['"]button['"]\s*\)/,
        'row exposes button semantics');
    assert.match(block, /\.tabIndex\s*=\s*0/, 'row is a keyboard tab stop');
    assert.match(block, /setAttribute\(\s*['"]aria-label['"]/, 'row has an accessible name');
    assert.match(block, /addEventListener\(\s*['"]keydown['"]/, 'row handles keydown');
    assert.match(block, /openModal\(\s*['"]add-friend-modal['"]\s*\)/,
        'activation opens the add-friend modal');
});

// friends/index.js touches `document` at import time, so happy-dom globals
// must exist first. Its re-exports also install the real window.openModal at
// import time, so the recording stub is (re)installed AFTER the import.
const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.requestAnimationFrame = (cb) => { cb(); return null; };
window.escapeHtml = (s) => String(s);
window.showToast = () => {};
globalThis.getCachedRelationships = async () => [];
globalThis.cacheRelationships = async () => {};
globalThis.getAvatarColor = () => '#000';
globalThis.getAvatarInitials = (n) => String(n).charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.loadUserInfo = () => {};
globalThis.AppState = {
    relationships: [],
    dmChannels: [],
    currentUser: { id: 'me', username: 'Me' },
    currentServer: null,
    currentChannel: null,
};
globalThis.PlexiAPI = { getRelationships: async () => [], getDMChannels: async () => [] };

const { renderFriendsList } = await import('../../src/js/friends/index.js');
const opened = [];
window.openModal = (id) => { opened.push(id); };

test('Enter and Space open Add Friend through the same path as a click, keeping focus', () => {
    document.body.innerHTML = '<div id="channel-list"></div>';
    renderFriendsList();
    const btn = document.querySelector('.add-friend-btn');
    assert.ok(btn, 'Add Friend row is rendered');

    assert.equal(btn.getAttribute('role'), 'button');
    assert.equal(btn.tabIndex, 0);
    assert.ok(btn.getAttribute('aria-label'), 'row has an accessible name');

    for (const key of ['Enter', ' ']) {
        opened.length = 0;
        btn.focus();
        btn.dispatchEvent(new window.KeyboardEvent('keydown', {
            key, bubbles: true, cancelable: true,
        }));
        assert.deepEqual(opened, ['add-friend-modal'], `${key} opens the same dialog as a click`);
        assert.equal(document.activeElement, btn,
            `${key} leaves focus on the persistent opener (no stranded focus)`);
    }

    // Pointer path is identical.
    opened.length = 0;
    btn.click();
    assert.deepEqual(opened, ['add-friend-modal'], 'click opens the same dialog');
});
