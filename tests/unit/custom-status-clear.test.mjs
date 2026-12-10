/**
 * Clearing a custom status is an explicit update, not an omission.
 *
 * The presence endpoint only touches the stored custom status when the
 * request carries `custom_status` / `custom_emoji`. The settings form used to
 * collapse an emptied field to `null`, and the API helper dropped every falsy
 * value, so saving with the text/emoji fields empty sent neither field and the
 * old status survived - there was no way to clear a custom status from the
 * UI. An explicit empty string is the clear signal; `null`/absent must stay
 * "leave unchanged" so a status-only update keeps the existing custom status.
 *
 * Assertions stay scalar/attribute only: no happy-dom DOM deep-diff.
 */
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
win.showToast = () => {};

const core = await import('../../src/js/api/core.js');
const usersApi = await import('../../src/js/api/users.js');

const BASE = 'https://plexichat.example/api/v1';

function okResponse(body) {
    return {
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: async () => body,
    };
}

/** Call updatePresence with the real request layer and return the JSON body. */
async function sentPresenceBody(...args) {
    let sent = null;
    globalThis.fetch = async (_url, options) => {
        sent = JSON.parse(options.body);
        return okResponse({ success: true });
    };
    await usersApi.updatePresence(...args);
    return sent;
}

beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await core.init(BASE, 'token-a');
});

afterEach(() => {
    core.cancelScheduledPersistentSave();
    core.clearSessionState();
});

test('clearing sends explicit empty strings so the server clears the status', async () => {
    const sent = await sentPresenceBody('online', '', '');

    assert.equal(Object.hasOwn(sent, 'custom_status'), true,
        'an emptied text field is still part of the payload');
    assert.equal(sent.custom_status, '', 'empty text is the clear signal');
    assert.equal(Object.hasOwn(sent, 'custom_emoji'), true,
        'an emptied emoji field is still part of the payload');
    assert.equal(sent.custom_emoji, '', 'empty emoji is the clear signal');
});

test('a status-only update omits the custom-status fields', async () => {
    const sent = await sentPresenceBody('idle');

    assert.equal(Object.hasOwn(sent, 'custom_status'), false,
        'omitting the text preserves an existing custom status');
    assert.equal(Object.hasOwn(sent, 'custom_emoji'), false,
        'omitting the emoji preserves an existing custom emoji');
});

test('a set update forwards text, emoji and expiry', async () => {
    const sent = await sentPresenceBody('dnd', 'In a meeting', '📋', '1h');

    assert.equal(sent.custom_status, 'In a meeting');
    assert.equal(sent.custom_emoji, '📋');
    assert.equal(sent.custom_status_expiry, '1h');
});

// --- settings form wiring -------------------------------------------------

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

const settingsStatus = await import('../../src/js/settings/profile/status.js');
const legacyStatus = await import('../../src/js/modules/settings/settings-profile.js');

function mountForm({ text = '', emoji = '', expiry = '', status = 'online' } = {}) {
    document.body.innerHTML = `
        <select id="presence-status">
            <option value="online">Online</option>
            <option value="idle">Away</option>
            <option value="dnd">Busy</option>
        </select>
        <select id="custom-status-expiry">
            <option value="">Never</option>
            <option value="1h">1 hour</option>
        </select>
        <input id="custom-status" />
        <input id="custom-emoji" />
    `;
    document.getElementById('custom-status').value = text;
    document.getElementById('custom-emoji').value = emoji;
    document.getElementById('custom-status-expiry').value = expiry;
    document.getElementById('presence-status').value = status;
}

function capturePresenceCalls() {
    const calls = { rest: [], ws: [] };
    PlexiAPI.updatePresence = async (...args) => {
        calls.rest.push(args);
        return {};
    };
    globalThis.WebSocketManager = {
        isConnected: () => true,
        updatePresence: (...args) => { calls.ws.push(args); },
    };
    return calls;
}

const evt = () => ({ preventDefault() {}, target: undefined });

test('the settings status form forwards cleared fields as empty strings', async () => {
    mountForm({ text: '', emoji: '' });
    const calls = capturePresenceCalls();

    await settingsStatus.handleStatusSubmit(evt());

    assert.equal(calls.rest.length, 1, 'one REST save');
    assert.equal(calls.rest[0][1], '', 'cleared text reaches the API as an empty string');
    assert.equal(calls.rest[0][2], '', 'cleared emoji reaches the API as an empty string');
    assert.equal(calls.ws.length, 1, 'the gateway is notified too');
    assert.equal(calls.ws[0][1], '', 'cleared text reaches the gateway as an empty string');
    assert.equal(calls.ws[0][2], '', 'cleared emoji reaches the gateway as an empty string');
});

test('the settings status form keeps text, emoji and expiry when set', async () => {
    mountForm({ text: 'Working', emoji: '💻', expiry: '1h' });
    const calls = capturePresenceCalls();

    await settingsStatus.handleStatusSubmit(evt());

    assert.equal(calls.rest[0][1], 'Working');
    assert.equal(calls.rest[0][2], '💻');
    assert.equal(calls.rest[0][3], '1h');
});

test('a form without custom-status inputs leaves the stored status untouched', async () => {
    document.body.innerHTML = `
        <select id="presence-status"><option value="online">Online</option></select>
    `;
    const calls = capturePresenceCalls();

    await settingsStatus.handleStatusSubmit(evt());

    assert.equal(calls.rest[0][1], null, 'missing text input means "leave unchanged"');
    assert.equal(calls.rest[0][2], null, 'missing emoji input means "leave unchanged"');
});

test('the legacy settings status form forwards cleared fields as empty strings', async () => {
    mountForm({ text: '', emoji: '' });
    const calls = capturePresenceCalls();

    await legacyStatus.handleStatusSubmit(evt());

    assert.equal(calls.rest.length, 1, 'one REST save');
    assert.equal(calls.rest[0][1], '', 'cleared text reaches the API as an empty string');
    assert.equal(calls.rest[0][2], '', 'cleared emoji reaches the API as an empty string');
    assert.equal(calls.ws[0][1], '', 'cleared text reaches the gateway as an empty string');
    assert.equal(calls.ws[0][2], '', 'cleared emoji reaches the gateway as an empty string');
});
