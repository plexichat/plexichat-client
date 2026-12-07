// Cross-layer Tab trap regression: the dialog service (ui/dialog.js) and the
// static modal stack (ui/modal.js) each install a document-level Tab trap.
// When one layer opens on top of the other it marks the layer below inert, but
// the lower trap kept running: it called preventDefault() and tried to focus a
// control inside the now-inert subtree (a no-op in browsers). Tab was
// swallowed and keyboard focus was stranded in the top layer.
//
// Each trap must yield when its own root has been inerted by a higher layer.
// Assertions are scalar / boolean only -- never deep-diff a happy-dom tree.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const {
    openModal,
    closeModal,
    setupModalCloseHandlers,
} = await import('../../src/js/ui/modal.js');
const {
    openDialog,
    closeActiveDialog,
} = await import('../../src/js/ui/dialog.js');

setupModalCloseHandlers();

function button(id) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = id;
    el.textContent = id;
    return el;
}

function legacyModal(ids) {
    const modal = document.createElement('div');
    modal.id = 'legacy-modal';
    modal.className = 'modal';
    const content = document.createElement('div');
    content.className = 'modal-content';
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');
    content.setAttribute('aria-label', 'Legacy modal');
    for (const id of ids) content.appendChild(button(id));
    modal.appendChild(content);
    document.body.appendChild(modal);
    return modal;
}

function dialogWith(ids) {
    const dialog = openDialog({ title: 'Nested dialog', showCloseButton: false });
    for (const id of ids) dialog.footer.appendChild(button(id));
    return dialog;
}

function keydown(key, options = {}) {
    const event = new window.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true, ...options,
    });
    document.activeElement.dispatchEvent(event);
    return event;
}

afterEach(() => {
    while (closeActiveDialog(undefined)) { /* drain the dialog stack */ }
    if (document.getElementById('legacy-modal')) closeModal('legacy-modal');
    document.body.textContent = '';
});

test('a dialog opened over a modal owns Tab (the modal trap yields)', () => {
    legacyModal(['legacy-a', 'legacy-b']);
    openModal('legacy-modal');

    const dialog = dialogWith(['dlg-a', 'dlg-b', 'dlg-c']);
    const middle = document.getElementById('dlg-b');
    middle.focus();

    const event = keydown('Tab');
    assert.equal(event.defaultPrevented, false,
        'the inert modal trap must not swallow Tab inside the nested dialog');
    assert.equal(document.activeElement, middle, 'focus stays in the dialog');

    // The dialog's own trap still wraps at its boundary.
    document.getElementById('dlg-c').focus();
    const wrapped = keydown('Tab');
    assert.equal(wrapped.defaultPrevented, true, 'dialog trap wraps at its last control');
    assert.equal(document.activeElement, document.getElementById('dlg-a'));
    assert.equal(dialog.isOpen, true);
});

test('a modal opened over a dialog owns Tab (the dialog trap yields)', () => {
    dialogWith(['dlg-a', 'dlg-b']);
    document.getElementById('dlg-a').focus();

    legacyModal(['legacy-a', 'legacy-b']);
    openModal('legacy-modal');

    const middle = document.getElementById('legacy-a');
    middle.focus();
    const event = keydown('Tab');
    assert.equal(event.defaultPrevented, false,
        'the inert dialog trap must not swallow Tab inside the modal on top');
    assert.equal(document.activeElement, middle, 'focus stays in the modal');

    // The modal's own trap still wraps at its boundary.
    document.getElementById('legacy-b').focus();
    const wrapped = keydown('Tab');
    assert.equal(wrapped.defaultPrevented, true, 'modal trap wraps at its last control');
    assert.equal(document.activeElement, document.getElementById('legacy-a'));
});
