/**
 * Regression: the settings presence/status picker persisted the chosen
 * status to 'plexichat-connected-status' BEFORE the save request ran.
 * A rejected (or thrown) updatePresence therefore still overwrote the
 * stored preference, so reopening settings (which seeds the select from
 * that key) — and the user panel — showed the failed choice as if it
 * had been saved, while the server kept the previous status.
 *
 * The preference must be written only after updatePresence succeeds.
 * Covers both implementations of the picker handlers:
 * src/js/settings/profile/status.js and
 * src/js/modules/settings/settings-profile.js.
 *
 * Assertions stay scalar only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const win = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

const toasts = [];
win.showToast = (message, type) => { toasts.push({ message, type }); };

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const settingsStatus = await import('../../src/js/settings/profile/status.js');
const legacyStatus = await import('../../src/js/modules/settings/settings-profile.js');

const KEY = 'plexichat-connected-status';

function mount(selected) {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    win.WebSocketManager = undefined;
    document.body.innerHTML = `
        <input id="custom-status" value="working late" />
        <input id="custom-emoji" value="" />
        <select id="presence-status">
            <option value="online">Online</option>
            <option value="idle">Away</option>
            <option value="dnd">Busy</option>
            <option value="invisible">Invisible</option>
        </select>
    `;
    document.getElementById('presence-status').value = selected;
    localStorage.setItem(KEY, 'online');
    toasts.length = 0;
}

const evt = () => ({ preventDefault() {}, target: undefined });

test('settings status submit: a rejected save does not persist the new status', async () => {
    mount('dnd');
    PlexiAPI.updatePresence = async () => ({ error: { message: 'presence locked' } });

    await settingsStatus.handleStatusSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'online',
        'stored preference keeps the previous status after a failed save');
    assert.equal(toasts.length, 1, 'one toast is shown');
    assert.equal(toasts[0].type, 'error', 'the toast is an error toast');
});

test('settings presence submit: a rejected save does not persist the new status', async () => {
    mount('idle');
    PlexiAPI.updatePresence = async () => ({ error: { message: 'presence locked' } });

    await settingsStatus.handlePresenceSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'online',
        'stored preference keeps the previous status after a failed save');
    assert.equal(toasts[0].type, 'error', 'the toast is an error toast');
});

test('settings status submit: a thrown save does not persist the new status', async () => {
    mount('dnd');
    PlexiAPI.updatePresence = async () => { throw new Error('fetch failed'); };

    await settingsStatus.handleStatusSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'online',
        'stored preference keeps the previous status when the request throws');
});

test('settings status submit: a successful save persists the new status', async () => {
    mount('dnd');
    PlexiAPI.updatePresence = async () => ({});

    await settingsStatus.handleStatusSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'dnd',
        'stored preference becomes the selected status after a successful save');
    assert.equal(toasts[0].type, 'success', 'the toast is a success toast');
});

test('settings presence submit: a successful save persists the new status', async () => {
    mount('idle');
    PlexiAPI.updatePresence = async () => ({});

    await settingsStatus.handlePresenceSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'idle',
        'stored preference becomes the selected status after a successful save');
});

test('legacy settings status submit: a rejected save does not persist the new status', async () => {
    mount('dnd');
    PlexiAPI.updatePresence = async () => ({ error: { message: 'presence locked' } });

    await legacyStatus.handleStatusSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'online',
        'stored preference keeps the previous status after a failed save');
});

test('legacy settings presence submit: a rejected save does not persist the new status', async () => {
    mount('idle');
    PlexiAPI.updatePresence = async () => ({ error: { message: 'presence locked' } });

    await legacyStatus.handlePresenceSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'online',
        'stored preference keeps the previous status after a failed save');
});

test('legacy settings presence submit: a successful save persists the new status', async () => {
    mount('idle');
    PlexiAPI.updatePresence = async () => ({});

    await legacyStatus.handlePresenceSubmit(evt());

    assert.equal(localStorage.getItem(KEY), 'idle',
        'stored preference becomes the selected status after a successful save');
});
