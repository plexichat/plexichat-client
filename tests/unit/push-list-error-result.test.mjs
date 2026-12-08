// Regression: PlexiAPI.request resolves a refusal as {error: {code, message}}
// instead of throwing. showPushSettingsModal() read only `result.tokens`, so a
// failed listPushTokens() fell through to the empty branch and painted
// "No devices registered." -- telling the user their account had no devices
// while the server still held them. A refused list must paint the load-error
// state, and a successful list must still paint the rows.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

// A granted permission keeps the settings content on screen without a prompt.
win.Notification = { permission: 'granted' };
globalThis.Notification = win.Notification;

win.renderSpinner = () => '<span class="spinner"></span>';
globalThis.renderLoadingBlock = () => '<div class="loading-block">Loading devices...</div>';
win.showToast = () => {};
globalThis.showToast = () => {};

let listResult;
globalThis.PlexiAPI = {
    listPushTokens: async () => listResult,
};
win.PlexiAPI = globalThis.PlexiAPI;

const push = await import('../../src/js/features/push.js');

test('a refused push-token list paints the load-error state, not the empty state', async () => {
    listResult = { error: { code: 503, message: 'push backend unavailable' } };

    await push.showPushSettingsModal();

    const list = document.getElementById('push-devices-list');
    assert.ok(list, 'the devices list container is rendered');
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy is cleared after the failed load');
    assert.match(list.textContent, /Error loading devices/, 'the failure is reported');
    assert.doesNotMatch(
        list.textContent,
        /No devices registered/,
        'a refused load is not misreported as an empty account',
    );
    assert.equal(
        list.querySelectorAll('.push-devices-load-error').length,
        1,
        'the error state carries its distinct class',
    );
});

test('a successful push-token list still paints the device rows', async () => {
    listResult = {
        tokens: [{ id: 'dev-1', platform: 'web', token_hint: 'abcd', device_id: 'web-1' }],
    };

    await push.showPushSettingsModal();

    const list = document.getElementById('push-devices-list');
    assert.equal(list.getAttribute('aria-busy'), 'false');
    assert.match(list.textContent, /web · abcd/, 'the device label is rendered');
    assert.equal(list.querySelectorAll('.unregister-device-btn').length, 1, 'the row has a Remove control');
    assert.doesNotMatch(list.textContent, /Error loading devices/);
});
