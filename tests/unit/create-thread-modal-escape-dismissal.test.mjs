// Usability/a11y regression: the "New Thread" dialog is a role="dialog" with
// aria-modal and is shown by a bare `classList.remove('hidden')`. It is not in
// the shared openModal/closeModal stack, so the central Escape handler never
// sees it: a keyboard user who opens it can only dismiss it by hunting for the
// x / Cancel button (the only keydown in this module is row Enter/Space, which
// never reaches the dialog). Escape must close it through the same path the
// buttons use, restoring the opener's focus.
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

globalThis.AppState = { currentChannel: { id: 'chan-1' } };
win.AppState = globalThis.AppState;
globalThis.PlexiAPI = {
    createThread: async () => ({ id: 'thread-1' }),
};
win.PlexiAPI = globalThis.PlexiAPI;
const showToast = () => {};
globalThis.showToast = showToast;
win.showToast = showToast;

const { showCreateThreadModal } = await import(
    '../../src/js/features/thread.js'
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

test('Create Thread modal closes on Escape and restores focus to the opener', async () => {
    document.getElementById('create-thread-modal')?.remove();
    const trigger = addTrigger('New thread');

    await showCreateThreadModal();

    const modal = document.getElementById('create-thread-modal');
    assert.ok(modal, 'modal exists');
    assert.equal(modal.classList.contains('hidden'), false, 'modal is visible');
    assert.ok(modal.querySelector('[role="dialog"]'), 'modal exposes a dialog role');

    // The dialog focuses its input on open, so focus is inside it, as it
    // would be for a real keyboard user.
    const input = modal.querySelector('#thread-name-input');
    assert.ok(input, 'dialog exposes the thread-name input');
    assert.equal(document.activeElement === input, true, 'focus is inside the dialog on open');

    pressEscape();

    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('Escape dismissal stays single-wired and shares the close-button focus restore', async () => {
    const modal = document.getElementById('create-thread-modal');
    assert.ok(modal, 'the cached modal from the first open is reused');

    // A second open must not stack a second document listener: one Escape
    // still closes it, and the button path restores focus the same way.
    const trigger = addTrigger('New thread again');
    await showCreateThreadModal();
    pressEscape();
    assert.equal(modal.classList.contains('hidden'), true, 'Escape closes the reopened dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns on reopen');

    const trigger2 = addTrigger('New thread third open');
    await showCreateThreadModal();
    modal.querySelector('[data-close]').focus();
    modal.querySelector('[data-close]').click();
    assert.equal(modal.classList.contains('hidden'), true, 'the close button closes the dialog');
    assert.equal(document.activeElement === trigger2, true, 'button close restores focus too');
});
