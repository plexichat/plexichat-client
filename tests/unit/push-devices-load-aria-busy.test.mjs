// Regression: showPushSettingsModal() paints a spinner into #push-devices-list
// and then awaits PlexiAPI.listPushTokens(). The spinner was visible, but the
// container was never marked busy, so assistive tech had no signal that the
// region was updating and could read stale content mid-fetch. The list must be
// aria-busy="true" while the request is in flight and settle back to "false"
// on the rows, empty, and error paths.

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

let resolveTokens;
let pending;
function armDeferred() {
    pending = new Promise((resolve) => { resolveTokens = resolve; });
}

globalThis.PlexiAPI = {
    listPushTokens: () => pending,
};
win.PlexiAPI = globalThis.PlexiAPI;

const push = await import('../../src/js/features/push.js');

test('push devices list is aria-busy while the token request is in flight', async () => {
    armDeferred();
    const showing = push.showPushSettingsModal();

    const list = document.getElementById('push-devices-list');
    assert.ok(list, 'the devices list container is rendered');
    assert.equal(list.getAttribute('aria-busy'), 'true', 'container is busy during the fetch');
    assert.ok(list.textContent.includes('Loading devices'), 'the visual loading indicator is present');

    resolveTokens({
        tokens: [{ id: 'dev-1', platform: 'web', token_hint: 'abcd', device_id: 'web-1' }],
    });
    await showing;

    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy is cleared once rows are painted');
    assert.equal(list.querySelectorAll('.unregister-device-btn').length, 1, 'the fetched row rendered');
});

test('push devices list clears aria-busy on empty and failed settles', async () => {
    armDeferred();
    const empty = push.showPushSettingsModal();
    const emptyList = document.getElementById('push-devices-list');
    assert.equal(emptyList.getAttribute('aria-busy'), 'true');
    resolveTokens({ tokens: [] });
    await empty;
    assert.equal(emptyList.getAttribute('aria-busy'), 'false', 'empty result clears busy');

    armDeferred();
    const failed = push.showPushSettingsModal();
    const failedList = document.getElementById('push-devices-list');
    assert.equal(failedList.getAttribute('aria-busy'), 'true');
    resolveTokens(Promise.reject(new Error('tokens unavailable')));
    await failed;
    assert.equal(failedList.getAttribute('aria-busy'), 'false', 'failed request clears busy');
    assert.ok(
        failedList.textContent.includes('Error loading devices'),
        'the load-error state replaced the spinner',
    );
});
