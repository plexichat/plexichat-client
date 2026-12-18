// Regression: loadDevices() painted whatever getDevices() returned whenever
// it landed, with no generation or account guard. The reused settings list
// therefore let a slow response from a superseded load (settings reopened
// while the first fetch was still in flight) or from the previous account
// (same-tab account switch) overwrite the reopened devices list -- with the
// previous context's device names and live rename/forget controls.
// Sibling reused-list loaders (server emoji/invites/webhooks/bans/audit log,
// applications) already fence on a generation counter plus the captured
// account, mirroring loadApplications after its fencing in 60df5418.
//
// Scalar/text assertions only -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

win.showToast = () => {};

globalThis.AppState = { currentUser: { id: 'user-a' } };

const fetches = [];
function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
function stubDeferredDevices() {
    PlexiAPI.getDevices = () => {
        const d = deferred();
        fetches.push(d);
        return d.promise;
    };
}
stubDeferredDevices();
const { loadDevices } = await import('../../src/js/settings/sessions/devices.js');

function device(marker) {
    return {
        id: `dev-${marker}`,
        name: marker,
        device_type: 'laptop',
        trusted: false,
        first_seen_at: 1704067200000,
        last_seen_at: 1704067200000,
    };
}

function reset() {
    AppState.currentUser = { id: 'user-a' };
    fetches.length = 0;
    stubDeferredDevices();
    document.body.innerHTML = '<div id="devices-list">Loading devices...</div>';
    return document.getElementById('devices-list');
}

test('a late devices response from a superseded load does not paint', async () => {
    const list = reset();
    const first = loadDevices();
    const second = loadDevices();

    fetches[1].resolve([device('MARKER_B_DEVICE')]);
    await second;
    fetches[0].resolve([device('MARKER_A_DEVICE')]);
    await first;

    assert.ok(list.textContent.includes('MARKER_B_DEVICE'), 'the newest load paints its rows');
    assert.equal(list.textContent.includes('MARKER_A_DEVICE'), false,
        'the superseded load must not overwrite the reopened list');
});

test('a late devices response for the previous account does not paint', async () => {
    const list = reset();
    const pending = loadDevices();
    AppState.currentUser = { id: 'user-b' };
    fetches[0].resolve([device('MARKER_A_DEVICE')]);
    await pending;

    assert.equal(list.textContent.includes('MARKER_A_DEVICE'), false,
        'the previous account devices must not resurface');
    assert.ok(list.textContent.includes('Loading devices...'),
        'the switched load still owns the list (loading state, not stale rows)');
});

test('a current devices load still paints its rows', async () => {
    const list = reset();
    PlexiAPI.getDevices = async () => [device('MARKER_A_DEVICE')];
    try {
        await loadDevices();
    } finally {
        stubDeferredDevices();
    }

    assert.ok(list.textContent.includes('MARKER_A_DEVICE'),
        'a load for the still-current account paints normally');
    assert.ok(list.querySelector('.device-item'), 'the painted row is a live device row');
});
