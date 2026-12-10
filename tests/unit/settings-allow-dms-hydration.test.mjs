// Regression: the "Allow DMs from server members" checkbox is binary and its
// change handler maps checked=true to allow_dms_from='everyone' and
// checked=false to 'friends' (settings/privacy/toggles.js). The hydration path
// in settings/account/cloud-settings.js treated BOTH 'everyone' and 'friends'
// as checked, so a friends-only account saw the toggle ON ("anyone can DM
// me"), and the next off/on round-trip silently widened DMs to everyone.
// Hydration and the handler now share one mapping in settings/utils.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

win.showToast = () => {};
globalThis.showToast = win.showToast;

const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getSettings = async () => ({ settings: {} });

let serverValue = 'everyone';
PlexiAPI.getMessagingSettings = async () => ({ allow_dms_from: serverValue });

const { loadCloudSettingsForSettingsPage } = await import(
    '../../src/js/settings/account/cloud-settings.js'
);
const { setupPrivacyToggles } = await import('../../src/js/settings/privacy/toggles.js');

function renderToggle() {
    document.body.innerHTML = '<input type="checkbox" id="allow-dms" checked>';
    return document.getElementById('allow-dms');
}

async function hydrate(value) {
    serverValue = value;
    const el = renderToggle();
    await loadCloudSettingsForSettingsPage();
    return el;
}

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('a friends-only account hydrates the allow-dms toggle as off', async () => {
    const el = await hydrate('friends');
    assert.equal(el.checked, false, "'friends' is the OFF state; showing it checked claims DMs are open to everyone");
});

test('only the everyone value hydrates the allow-dms toggle as on', async () => {
    assert.equal((await hydrate('everyone')).checked, true);
    assert.equal((await hydrate('none')).checked, false);
});

test('the hydrated state round-trips through the change handler', async () => {
    // OFF -> ON must write 'everyone'; ON -> OFF must write 'friends'. If the
    // hydration disagrees with the handler, this round-trip is what silently
    // widens a friends-only account.
    for (const [server, expectedWrite] of [
        ['friends', 'everyone'],
        ['everyone', 'friends'],
        ['none', 'everyone'],
    ]) {
        const el = await hydrate(server);
        let written = null;
        PlexiAPI.updateMessagingSettings = async (body) => {
            written = body.allow_dms_from;
            return { success: true };
        };
        setupPrivacyToggles();

        el.checked = !el.checked;
        el.dispatchEvent(new win.Event('change', { bubbles: true }));
        await settle();

        assert.equal(written, expectedWrite, `${server}: flipping the toggle writes ${expectedWrite}`);
    }
});
