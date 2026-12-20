// Usability/privacy regression: handleStatusSubmit()/handlePresenceSubmit()
// awaited PlexiAPI.updatePresence() and then, unconditionally, persisted the
// chosen status to the shared 'plexichat-connected-status' key and pushed it
// into the gateway via WebSocketManager.updatePresence(). A same-tab account
// switch reuses this module: the request was sent with the previous account's
// credentials, but by the time it settles the socket and the stored preference
// belong to the new account, so the continuation set the new account's
// presence to the old one's choice (and could leak its custom status text).
// The handlers must capture the account at submit time and drop the
// continuation when it changed.
//
// Covers both implementations of the picker handlers:
// src/js/settings/profile/status.js and
// src/js/modules/settings/settings-profile.js.
//
// Assertions stay scalar only: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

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
const MARKER = 'plexichat-active-user-id';

function mount(selected = 'dnd') {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.sessionStorage = win.sessionStorage;
    globalThis.PlexiAPI = PlexiAPI;
    win.PlexiAPI = PlexiAPI;
    document.body.innerHTML = `
        <input id="custom-status" value="working late" />
        <input id="custom-emoji" value="" />
        <select id="presence-status">
            <option value="online">Online</option>
            <option value="idle">Away</option>
            <option value="dnd">Busy</option>
        </select>
    `;
    document.getElementById('presence-status').value = selected;
    localStorage.clear();
    localStorage.setItem(KEY, 'online');
    toasts.length = 0;
}

/** A deferred updatePresence: the save stays pending until settle(). */
function installDeferredApi() {
    let resolve;
    const pending = new Promise((done) => { resolve = done; });
    PlexiAPI.updatePresence = () => pending;
    return { settle: (value = {}) => resolve(value) };
}

/** Record the payloads pushed into the gateway. */
function captureGateway() {
    const calls = [];
    globalThis.WebSocketManager = {
        isConnected: () => true,
        updatePresence: (...args) => { calls.push(args); },
    };
    return calls;
}

const evt = () => ({ preventDefault() {}, target: undefined });

test('settings status save: a switch mid-request must not touch the new account', async () => {
    mount();
    const state = { currentUser: { id: 'user-A' } };
    globalThis.AppState = state;
    const api = installDeferredApi();
    const gateway = captureGateway();

    const saving = settingsStatus.handleStatusSubmit(evt());
    // Same-tab switch while A's save is in flight.
    state.currentUser = { id: 'user-B' };
    api.settle();
    await saving;

    assert.equal(gateway.length, 0,
        'the previous account status must not reach the new account gateway');
    assert.equal(localStorage.getItem(KEY), 'online',
        'the new account keeps its own stored status');
    assert.equal(toasts.length, 0,
        'no success toast for a save that belongs to the previous account');
});

test('settings presence save: a switch mid-request must not touch the new account', async () => {
    mount('idle');
    const state = { currentUser: { id: 'user-A' } };
    globalThis.AppState = state;
    const api = installDeferredApi();
    const gateway = captureGateway();

    const saving = settingsStatus.handlePresenceSubmit(evt());
    state.currentUser = { id: 'user-B' };
    api.settle();
    await saving;

    assert.equal(gateway.length, 0, 'no presence push into the new account gateway');
    assert.equal(localStorage.getItem(KEY), 'online', 'stored status is not overwritten');
});

test('settings status save: an unchanged account still applies the status', async () => {
    mount();
    globalThis.AppState = { currentUser: { id: 'user-A' } };
    const api = installDeferredApi();
    const gateway = captureGateway();

    const saving = settingsStatus.handleStatusSubmit(evt());
    api.settle();
    await saving;

    assert.equal(gateway.length, 1, 'the gateway is notified for the same account');
    assert.equal(gateway[0][0], 'dnd', 'the chosen status reaches the gateway');
    assert.equal(localStorage.getItem(KEY), 'dnd', 'the chosen status is persisted');
});

test('settings save: the reconciled marker alone detects the switch', async () => {
    mount('idle');
    delete globalThis.AppState;
    localStorage.setItem(MARKER, 'user-A');
    const api = installDeferredApi();
    const gateway = captureGateway();

    const saving = settingsStatus.handlePresenceSubmit(evt());
    localStorage.setItem(MARKER, 'user-B');
    api.settle();
    await saving;

    assert.equal(gateway.length, 0, 'the marker change drops the continuation');
    assert.equal(localStorage.getItem(KEY), 'online', 'stored status is not overwritten');
});

test('legacy settings status save: a switch mid-request must not touch the new account', async () => {
    mount();
    const state = { currentUser: { id: 'user-A' } };
    globalThis.AppState = state;
    const api = installDeferredApi();
    const gateway = captureGateway();

    const saving = legacyStatus.handleStatusSubmit(evt());
    state.currentUser = { id: 'user-B' };
    api.settle();
    await saving;

    assert.equal(gateway.length, 0, 'no presence push into the new account gateway');
    assert.equal(localStorage.getItem(KEY), 'online', 'stored status is not overwritten');
});

test('legacy settings presence save: a switch mid-request must not touch the new account', async () => {
    mount('idle');
    const state = { currentUser: { id: 'user-A' } };
    globalThis.AppState = state;
    const api = installDeferredApi();
    const gateway = captureGateway();

    const saving = legacyStatus.handlePresenceSubmit(evt());
    state.currentUser = { id: 'user-B' };
    api.settle();
    await saving;

    assert.equal(gateway.length, 0, 'no presence push into the new account gateway');
    assert.equal(localStorage.getItem(KEY), 'online', 'stored status is not overwritten');
});
