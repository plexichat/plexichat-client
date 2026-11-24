// Usability/a11y regression: the "Scheduled Messages" dialog is a role="dialog"
// with aria-modal and is shown by a bare `classList.remove('hidden')`. It is not
// in the shared openModal/closeModal stack, so the central Escape handler never
// sees it: a keyboard user who opens it can only dismiss it by hunting for the
// × button. Escape must close it through the same path the buttons use,
// restoring the opener's focus.
//
// Assertions are deliberately scalar (focus identity / class flags) so the
// test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Event = win.Event;

globalThis.AppState = {
    currentChannel: { id: 'chan-1' },
    currentUser: { id: 'user-1' },
};
win.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
    listScheduledMessages: async () => ({ scheduled_messages: [] }),
};
win.PlexiAPI = globalThis.PlexiAPI;
const showToast = () => {};
globalThis.showToast = showToast;
win.showToast = showToast;

const { showScheduledMessagesModal } = await import(
    '../../src/js/features/scheduled.js'
);

function pressEscape() {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new win.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
    }));
}

function addTrigger(label) {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = label;
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

test('Scheduled Messages modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('scheduled-messages-modal')?.remove();
    const trigger = addTrigger('Scheduled messages');

    await showScheduledMessagesModal();

    const modal = document.getElementById('scheduled-messages-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    assert.ok(modal.querySelector('[role="dialog"]'), 'modal exposes a dialog role');

    // Focus sits inside the dialog, as it would for a real keyboard user.
    const closeBtn = modal.querySelector('.icon-btn[data-close]');
    assert.ok(closeBtn, 'dialog exposes the close button');
    closeBtn.focus();

    pressEscape();

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('Escape dismissal stays single-wired and shares the close-button focus restore', async () => {
    const modal = document.getElementById('scheduled-messages-modal');
    assert.ok(modal, 'the cached modal from the first open is reused');

    // A second open must not stack a second document listener: one Escape
    // still closes it, and the button path restores focus the same way.
    const trigger = addTrigger('Scheduled messages again');
    await showScheduledMessagesModal();
    modal.querySelector('#create-scheduled-msg-btn').focus();
    pressEscape();
    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the reopened dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns on reopen');

    const trigger2 = addTrigger('Scheduled messages third open');
    await showScheduledMessagesModal();
    modal.querySelector('[data-close]').focus();
    modal.querySelector('[data-close]').click();
    assert.equal(modal.classList.contains('hidden'), true, 'the close button closes the dialog');
    assert.equal(document.activeElement === trigger2, true, 'button close restores focus too');
});
