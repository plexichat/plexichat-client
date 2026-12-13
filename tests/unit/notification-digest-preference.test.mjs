// The daily digest is an opt-in account notification preference. It must be
// off by default, write `daily_digest` through the existing cloud-settings
// flow when flipped, keep the prior value when the write is refused, and have
// the cloud loader reflect the stored value back into the switch.
//
// Plain scalar/boolean assertions only — no happy-dom DOM deep-diff.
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

const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });

document.body.innerHTML = `
    <input type="checkbox" id="daily-digest">
`;

const { setupTheme } = await import('../../src/js/settings/appearance/index.js');
const { flushPendingSettingSyncs } = await import('../../src/js/ui/theme.js');
const { PlexiAPI } = await import('../../src/js/api.js');
const { loadCloudSettingsForSettingsPage } = await import(
    '../../src/js/settings/account/cloud-settings.js'
);

const cloudWrites = [];
let cloudWriteOutcome = { success: true };
PlexiAPI.setSetting = async (key, value) => {
    cloudWrites.push([key, value]);
    return cloudWriteOutcome;
};
PlexiAPI.getSettings = async () => ({ settings: {} });
PlexiAPI.getMessagingSettings = async () => ({});
win.PlexiAPI = PlexiAPI;

setupTheme();

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function flip(id, checked) {
    const input = document.getElementById(id);
    input.checked = checked;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
}

test('the digest switch starts off', () => {
    assert.equal(document.getElementById('daily-digest').checked, false);
    assert.equal(localStorage.getItem('plexichat-daily-digest:user-1'), null);
});

test('turning the digest on writes the account setting', async () => {
    cloudWrites.length = 0;
    flip('daily-digest', true);

    assert.equal(localStorage.getItem('plexichat-daily-digest:user-1'), 'true');

    flushPendingSettingSyncs();
    await tick();
    assert.deepEqual(cloudWrites, [['daily_digest', 'true']]);
});

test('a refused write keeps the prior value', async () => {
    cloudWrites.length = 0;
    toasts.length = 0;
    cloudWriteOutcome = { error: { code: 500, message: 'boom' } };

    flip('daily-digest', false);
    flushPendingSettingSyncs();
    await tick();

    assert.equal(document.getElementById('daily-digest').checked, true);
    assert.equal(localStorage.getItem('plexichat-daily-digest:user-1'), 'true');
    assert.ok(
        toasts.some((t) => t.type === 'error' && t.message.includes('Failed to update')),
        'the user is told the digest was not saved',
    );
    cloudWriteOutcome = { success: true };
});

test('cloud settings drive the digest switch and its local mirror', async () => {
    PlexiAPI.getSettings = async () => ({ settings: { daily_digest: 'false' } });
    localStorage.setItem('plexichat-daily-digest:user-1', 'true');
    document.getElementById('daily-digest').checked = true;

    await loadCloudSettingsForSettingsPage();

    assert.equal(document.getElementById('daily-digest').checked, false);
    assert.equal(localStorage.getItem('plexichat-daily-digest:user-1'), 'false');
});
