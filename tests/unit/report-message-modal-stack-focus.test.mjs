// UX regression: the "Report Message" dialog was created ad hoc and toggled
// `.hidden` directly instead of joining the shared modal stack in ui/modal.js.
// It moved focus to its first field, but Tab walked straight out into the page
// behind the overlay, Escape did nothing, and dismissing it dropped focus on
// <body> instead of the control that opened it. Route it through
// openModal/closeModal like the pinned-messages and convert-to-edit dialogs in
// the same module.
//
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
win.renderSpinner = () => '';
globalThis.getAvatarColor = win.getAvatarColor = () => '#123456';
globalThis.AppState = win.AppState = {
    currentUser: { id: 'user-me' },
    currentChannel: { id: 'chan-1' },
    currentServer: { id: 'server-1' },
};

const { setupModalCloseHandlers } = await import('../../src/js/ui/modal.js');
await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = win.MessageActions;

setupModalCloseHandlers();

function opener() {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Report';
    document.body.appendChild(button);
    button.focus();
    return button;
}

function keydown(key) {
    const target = document.activeElement || document.body;
    const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

test('Report Message dialog traps Tab and Escape, and restores focus to its opener', () => {
    const trigger = opener();

    MessageActions.showReportMessageModal({
        id: 'msg-1', author_id: 'user-1', author_username: 'Ada', content: 'hello',
    });
    const modal = document.getElementById('report-message-modal');
    assert.ok(modal, 'dialog exists');
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');
    assert.equal(modal.contains(document.activeElement), true, 'focus moves into the dialog on open');

    const focusables = Array.from(modal.querySelectorAll(FOCUSABLE));
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    last.focus();
    const tab = keydown('Tab');
    assert.equal(tab.defaultPrevented, true, 'Tab is trapped inside the dialog');
    assert.equal(document.activeElement === first, true, 'Tab wraps from the last to the first control');

    keydown('Escape');
    assert.equal(modal.classList.contains('hidden'), true, 'Escape dismisses the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');
});

test('dismiss controls leave the stack and restore focus too', () => {
    const trigger = opener();

    MessageActions.showReportMessageModal({ id: 'msg-2', author_id: 'user-2', content: 'again' });
    const modal = document.getElementById('report-message-modal');
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');

    modal.querySelector('.modal-actions [data-close]').click();
    assert.equal(modal.classList.contains('hidden'), true, 'Cancel hides the dialog');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the opener');

    // A second open must still capture its own opener (the stack entry was
    // removed on close, not just hidden).
    MessageActions.showReportMessageModal({ id: 'msg-3', author_id: 'user-3', content: 'third' });
    assert.equal(modal.classList.contains('hidden'), false, 'dialog reopens');
    assert.equal(modal.getAttribute('role'), 'dialog', 'dialog semantics come from the shared stack');
    assert.equal(modal.getAttribute('aria-modal'), 'true');
});
