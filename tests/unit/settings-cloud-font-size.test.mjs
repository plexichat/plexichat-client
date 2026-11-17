// Regression: the cloud-settings loader must clamp a server-supplied
// font_size before writing --font-size-base and localStorage.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

let settings = {};
const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getSettings = async () => ({ settings });
PlexiAPI.getMessagingSettings = async () => ({ error: new Error('skip') });
const { loadCloudSettingsForSettingsPage } = await import(
    '../../src/js/settings/account/cloud-settings.js'
);

test('cloud font_size is clamped before reaching the CSS custom property', async () => {
    document.body.innerHTML = `
        <input type="range" id="font-size" min="12" max="20">
        <span id="font-size-value"></span>
    `;
    settings = { font_size: '14px; color:red' };

    await loadCloudSettingsForSettingsPage();

    assert.equal(document.documentElement.style.getPropertyValue('--font-size-base'), '14px');
    assert.equal(localStorage.getItem('plexichat-font-size'), '14');
});
