// Usability/a11y regression: the "Push Notifications" dialog is shown by a
// bare `classList.remove('hidden')`. It owns its own show/hide (it is not in
// the shared openModal/closeModal stack), so the central Escape handler never
// sees it: keyboard users who open it can only dismiss it by hunting for the
// × / overlay. Escape must close it through the same path those controls use,
// restoring the opener's focus.
//
// Assertions are deliberately scalar (focus identity / class flags) so the test
// never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Event = win.Event;

const NotificationStub = { permission: 'default' };
win.Notification = NotificationStub;
globalThis.Notification = NotificationStub;

const showToast = () => {};
globalThis.showToast = showToast;
win.showToast = showToast;

globalThis.renderLoadingBlock = () => '<div class="skeleton-loading-overlay">Loading settings...</div>';

globalThis.PlexiAPI = {
    listPushTokens: async () => ({ tokens: [] }),
};
win.PlexiAPI = globalThis.PlexiAPI;

const { showPushSettingsModal } = await import('../../src/js/features/push.js');

function keydown(key) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new win.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
    }));
}

test('Push Settings modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('push-settings-modal')?.remove();
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Push settings';
    document.body.appendChild(trigger);
    trigger.focus();

    await showPushSettingsModal();

    const modal = document.getElementById('push-settings-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    const dialog = modal.querySelector('[role="dialog"]');
    assert.ok(dialog, 'modal exposes a dialog role');

    // Focus sits inside the dialog when Escape is pressed, as for a real user.
    const closeBtn = modal.querySelector('[data-close]');
    assert.ok(closeBtn, 'dialog exposes a close button');
    closeBtn.focus();

    keydown('Escape');

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});
