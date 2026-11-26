// Usability regression: the "Enable Notifications" button in the push settings
// modal entered a loading state (disabled + spinner + "Requesting...") before
// awaiting Notification.requestPermission(). When the browser refused the
// prompt (the promise rejects, e.g. in an insecure context), the catch showed an
// error toast but never re-enabled the button or restored its label, so the
// control spun forever and the user could not retry. This test drives the real
// click handler and asserts the user-facing feedback and control state after a
// rejected prompt.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

// A permission prompt that exists but rejects. This is the error path the
// original handler never recovered from.
let requestCount = 0;
const NotificationStub = {
    permission: 'default',
    requestPermission: async () => {
        requestCount += 1;
        throw new Error('permission prompt blocked');
    },
};
win.Notification = NotificationStub;
globalThis.Notification = NotificationStub;

const toasts = [];
const showToast = (message, type) => {
    toasts.push({ message: String(message), type });
};
globalThis.showToast = showToast;
win.showToast = showToast;

// Keep the spinner as a plain, inert marker: all we care about is that the
// loading label is replaced with the real one on failure.
win.renderSpinner = () => '<span class="spinner"></span>';
globalThis.renderLoadingBlock = () => '<div class="skeleton-loading-overlay">Loading settings...</div>';

globalThis.PlexiAPI = {
    listPushTokens: async () => ({ tokens: [] }),
};
win.PlexiAPI = globalThis.PlexiAPI;

const push = await import('../../src/js/features/push.js');

// The async click handler is not awaited by `click()`, so drain microtasks
// before reading the DOM (the permission stub rejects immediately).
const settle = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

test('a rejected permission prompt reports the error and clears the button loading state', async () => {
    await push.showPushSettingsModal();

    const btn = document.getElementById('request-push-perm-btn');
    assert.ok(btn, 'the Enable Notifications button is rendered');
    assert.equal(btn.disabled, false, 'the button starts enabled');

    btn.click();
    await settle();

    assert.equal(requestCount, 1, 'the permission prompt was actually requested');
    assert.equal(
        toasts.some((t) => t.message === 'Failed to request permission' && t.type === 'error'),
        true,
        'the failure is reported as an error toast',
    );
    assert.equal(btn.disabled, false, 'the button is re-enabled after the error');
    assert.equal(
        btn.textContent,
        'Enable Notifications',
        'the loading label is replaced with the original label after the error',
    );
});
