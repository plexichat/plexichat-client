// A settings-page hydration pass must not overwrite a notification toggle the
// user changed while the cloud read was in flight, and a read that lands while
// that change's own write is still pending must not undo it either. The
// appearance controls already have a dirty guard; the notification switches did
// not, so a slow getSettings() response silently flipped the switch (and the
// local mirror) back to the stored value the user had just changed.
// Plain scalar/boolean assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.CustomEvent = win.CustomEvent;
globalThis.Event = win.Event;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
win.AppState = { currentUser: { id: 'user-1' } };
globalThis.AppState = win.AppState;

win.showToast = () => {};

document.body.innerHTML = `
    <input type="checkbox" id="dm-notifications" checked>
    <input type="checkbox" id="mention-notifications" checked>
`;

const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
const { flushPendingSettingSyncs } = await import('../../src/js/ui/theme.js');
const { PlexiAPI } = await import('../../src/js/api.js');
const { loadCloudSettingsForSettingsPage } = await import(
    '../../src/js/settings/account/cloud-settings.js'
);

const DM_KEY = 'plexichat-dm-notif:user-1';
PlexiAPI.setSetting = async () => ({ success: true });
PlexiAPI.getMessagingSettings = async () => ({});
win.PlexiAPI = PlexiAPI;
setupTheme();

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function flip(id, checked) {
    const input = document.getElementById(id);
    input.checked = checked;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

test('an in-flight cloud read does not overwrite a toggle changed during the request', async () => {
    const settings = deferred();
    PlexiAPI.getSettings = () => settings.promise;

    const loading = loadCloudSettingsForSettingsPage();
    flip('dm-notifications', false);
    settings.resolve({ settings: { dm_notifications: true } });
    await loading;

    assert.equal(
        document.getElementById('dm-notifications').checked,
        false,
        'the user choice survives the hydration pass',
    );
    assert.equal(localStorage.getItem(DM_KEY), 'false');

    flushPendingSettingSyncs();
    await tick();
});

test('a cloud read cannot undo a change whose write is still pending', async () => {
    flip('dm-notifications', true);
    PlexiAPI.getSettings = async () => ({ settings: { dm_notifications: false } });

    await loadCloudSettingsForSettingsPage();

    assert.equal(document.getElementById('dm-notifications').checked, true);
    assert.equal(localStorage.getItem(DM_KEY), 'true');

    flushPendingSettingSyncs();
    await tick();
});

test('an untouched toggle still hydrates from the account value', async () => {
    PlexiAPI.getSettings = async () => ({ settings: { dm_notifications: false } });

    await loadCloudSettingsForSettingsPage();

    assert.equal(document.getElementById('dm-notifications').checked, false);
    assert.equal(localStorage.getItem(DM_KEY), 'false');
});
