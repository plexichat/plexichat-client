/**
 * Feedback completeness: PlexiAPI.request throws on a network/fetch failure
 * (it only resolves with `{error}` for HTTP responses). handleStatusSubmit()
 * and handlePresenceSubmit() only inspected `result.error`, so a dropped
 * connection left the user with no feedback at all — the status/presence write
 * simply vanished with an unhandled rejection. A thrown failure must surface a
 * visible error toast, just like the 2FA and session-revoke flows.
 *
 * Assertions stay scalar/boolean only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const { handleStatusSubmit, handlePresenceSubmit } = await import(
    '../../src/js/settings/profile/status.js'
);

function mount() {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    document.body.innerHTML = `
        <input id="custom-status" />
        <input id="custom-emoji" />
        <select id="presence-status">
            <option value="dnd">Do not disturb</option>
        </select>
    `;
    document.getElementById('custom-status').value = 'working late';
    document.getElementById('custom-emoji').value = '🌙';
    document.getElementById('presence-status').value = 'dnd';
    toasts.length = 0;
}

test('a thrown network error while saving status surfaces a visible error toast', async () => {
    mount();
    PlexiAPI.updatePresence = async () => { throw new Error('fetch failed'); };

    await handleStatusSubmit({ preventDefault() {} });

    assert.equal(toasts.length, 1, 'an error toast is shown');
    assert.equal(toasts[0].type, 'error', 'the toast is an error toast');
    assert.equal(toasts[0].message.indexOf('fetch failed') !== -1, true,
        'the failure names the network error');
});

test('a thrown network error while saving presence surfaces a visible error toast', async () => {
    mount();
    PlexiAPI.updatePresence = async () => { throw new Error('fetch failed'); };

    await handlePresenceSubmit({ preventDefault() {} });

    assert.equal(toasts.length, 1, 'an error toast is shown');
    assert.equal(toasts[0].type, 'error', 'the toast is an error toast');
    assert.equal(toasts[0].message.indexOf('fetch failed') !== -1, true,
        'the failure names the network error');
});
