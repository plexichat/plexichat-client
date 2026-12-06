// Notification preference toggles must be real account settings: flipping one
// writes through to the server, a refused write is reverted and reported, and
// the cloud loader reflects the server's value back into the control. The old
// switches only touched localStorage and toasted success for every write, so
// they disagreed with the account and lied about failures.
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
    <input type="checkbox" id="dm-notifications" checked>
    <input type="checkbox" id="mention-notifications" checked>
    <input type="checkbox" id="desktop-notifications" checked>
    <input type="checkbox" id="notification-sounds" checked>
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

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function flip(id) {
    const input = document.getElementById(id);
    input.checked = !input.checked;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
}

test('flipping the DM toggle writes the account setting, not just localStorage', async () => {
    cloudWrites.length = 0;
    flip('dm-notifications');

    assert.equal(localStorage.getItem('plexichat-dm-notif:user-1'), 'false');
    flushPendingSettingSyncs();
    await tick();
    assert.deepEqual(cloudWrites, [['dm_notifications', 'false']]);
});

test('a refused cloud write reverts the toggle and reports the failure', async () => {
    cloudWrites.length = 0;
    toasts.length = 0;
    cloudWriteOutcome = { error: { code: 500, message: 'boom' } };

    flip('mention-notifications');
    flushPendingSettingSyncs();
    await tick();

    assert.equal(document.getElementById('mention-notifications').checked, true);
    assert.equal(localStorage.getItem('plexichat-mention-notif:user-1'), 'true');
    assert.ok(
        toasts.some((t) => t.type === 'error' && t.message.includes('Failed to update')),
        'the user is told the preference was not saved',
    );
    cloudWriteOutcome = { success: true };
});

test('cloud settings drive the notification toggles and their local mirror', async () => {
    PlexiAPI.getSettings = async () => ({
        settings: { dm_notifications: false, mention_notifications: true },
    });
    localStorage.setItem('plexichat-dm-notif:user-1', 'true');
    document.getElementById('dm-notifications').checked = true;

    await loadCloudSettingsForSettingsPage();

    assert.equal(document.getElementById('dm-notifications').checked, false);
    assert.equal(localStorage.getItem('plexichat-dm-notif:user-1'), 'false');
    assert.equal(document.getElementById('mention-notifications').checked, true);
});

test('a blocked browser permission does not report desktop notifications as enabled', async () => {
    Object.defineProperty(win, 'Notification', {
        configurable: true,
        value: class {
            static permission = 'denied';
            static requestPermission() { throw new Error('must not prompt when already denied'); }
        },
    });
    toasts.length = 0;
    const input = document.getElementById('desktop-notifications');
    input.checked = false;

    flip('desktop-notifications'); // attempt to turn it on
    await tick();

    assert.equal(input.checked, false, 'the switch is left off');
    assert.equal(localStorage.getItem('plexichat-browser-notif'), 'false');
    assert.ok(
        toasts.some((t) => t.type === 'error' && t.message.includes('blocked')),
        'the user is told why desktop notifications cannot be enabled',
    );
    delete win.Notification;
});
