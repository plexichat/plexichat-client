// Usability/a11y regression: the "Forward Message" modal is a role="dialog"
// with aria-modal, but it opens with a bare `classList.remove('hidden')`. Focus
// stays on the context-menu trigger (or <body>), so keyboard and screen-reader
// users have to tab through the whole page behind the overlay to reach the
// target <select>. Focus must move into the dialog on open and return to the
// opener on every close path (close button, Cancel, overlay, successful send).
//
// Assertions are deliberately scalar (focus identity / class flags) so the test
// never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;

globalThis.AppState = { servers: [], channels: {}, currentServer: {}, currentChannel: {} };
globalThis.PlexiAPI = {
    getDMChannels: async () => [{ id: 'chan-1', name: 'alice' }],
    forwardMessage: async () => ({}),
};
globalThis.showToast = () => {};
window.AppState = globalThis.AppState;
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = globalThis.showToast;

const { showForwardModal } = await import(
    '../../src/js/features/forward.js'
);

function freshTrigger() {
    document.getElementById('forward-modal')?.remove();
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Forward';
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

function focusInsideDialog() {
    // Simulate the real world where, after the dialog opens, the user's focus
    // sits on a control inside it. Without this, happy-dom's .click() leaves
    // activeElement on the opener and a restore assertion would pass vacuously.
    const select = document.querySelector('#forward-modal #forward-target');
    assert.ok(select, 'dialog exposes the target select');
    select.focus();
}

const MESSAGE = { id: 'msg-1', author_username: 'alice', content: 'hello' };

test('Forward Message modal moves focus into the dialog on open', async () => {
    const trigger = freshTrigger();
    assert.equal(document.activeElement === trigger, true, 'precondition: opener focused');

    await showForwardModal(MESSAGE);

    const modal = document.getElementById('forward-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    const dialog = modal.querySelector('[role="dialog"]');
    assert.ok(dialog, 'modal exposes a dialog role');
    assert.equal(dialog.contains(document.activeElement), true,
        'focus must move inside the dialog when it opens');
});

test('Forward Message modal restores focus to the opener via the close button', async () => {
    const trigger = freshTrigger();
    await showForwardModal(MESSAGE);
    focusInsideDialog();

    const modal = document.getElementById('forward-modal');
    const closeButton = modal.querySelector('.modal-header [data-close]');
    assert.ok(closeButton, 'dialog exposes a close button');
    closeButton.click();

    assert.equal(modal.classList.contains('hidden'), true, 'close hides the modal');
    assert.equal(document.activeElement === trigger, true,
        'focus returns to the opener when the dialog closes');
});

test('Forward Message modal restores focus to the opener via Cancel', async () => {
    const trigger = freshTrigger();
    await showForwardModal(MESSAGE);
    focusInsideDialog();

    const modal = document.getElementById('forward-modal');
    const cancel = Array.from(modal.querySelectorAll('[data-close]'))
        .find((b) => b.textContent.trim() === 'Cancel');
    assert.ok(cancel, 'dialog exposes a Cancel button');
    cancel.click();

    assert.equal(modal.classList.contains('hidden'), true, 'Cancel hides the modal');
    assert.equal(document.activeElement === trigger, true,
        'focus returns to the opener when Cancel closes the dialog');
});

test('Forward Message modal restores focus to the opener via the overlay', async () => {
    const trigger = freshTrigger();
    await showForwardModal(MESSAGE);
    focusInsideDialog();

    const modal = document.getElementById('forward-modal');
    const overlay = modal.querySelector('.modal-overlay');
    assert.ok(overlay, 'dialog exposes an overlay');
    overlay.click();

    assert.equal(modal.classList.contains('hidden'), true, 'overlay hides the modal');
    assert.equal(document.activeElement === trigger, true,
        'focus returns to the opener when the overlay closes the dialog');
});

test('Forward Message modal restores focus after a successful forward', async () => {
    const trigger = freshTrigger();
    await showForwardModal(MESSAGE);
    focusInsideDialog();

    const modal = document.getElementById('forward-modal');
    modal.querySelector('#forward-target').value = 'chan-1';
    const forwardBtn = modal.querySelector('#confirm-forward-btn');
    assert.ok(forwardBtn, 'dialog exposes the forward button');
    forwardBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(modal.classList.contains('hidden'), true, 'successful send hides the modal');
    assert.equal(document.activeElement === trigger, true,
        'focus returns to the opener after a successful forward');
});
