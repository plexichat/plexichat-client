// Regression: the dialog service and the shared modal stack each inert the
// page behind them, but each restore dropped the other layer's protection.
// Closing a confirmation opened from a modal (delete role in Server Settings,
// for example) handed the page back to keyboard / screen-reader users while
// the modal was still open -- and the same happened in the other direction.
//
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { openModal, closeModal, setupModalCloseHandlers } = await import('../../src/js/ui/modal.js');
const { openDialog, closeActiveDialog } = await import('../../src/js/ui/dialog.js');

setupModalCloseHandlers();

function makeHostModal(id = 'host-modal') {
    const modal = document.createElement('div');
    modal.id = id;
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <button type="button">Delete role</button>
        </div>
    `;
    document.body.appendChild(modal);
    return modal;
}

function makePage() {
    const page = document.createElement('div');
    page.id = 'page-content';
    document.body.appendChild(page);
    return page;
}

afterEach(() => {
    while (closeActiveDialog(undefined)) { /* drain the dialog stack */ }
    document.querySelectorAll('.modal[id]').forEach((modal) => closeModal(modal.id));
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

test('closing a dialog opened from a modal keeps the page inert for the modal', () => {
    const page = makePage();
    const modal = makeHostModal();
    openModal(modal.id);

    assert.equal(page.hasAttribute('inert'), true, 'the modal owns the background');

    const dialog = openDialog({ title: 'Delete role' });
    assert.equal(page.hasAttribute('inert'), true);

    dialog.close();

    assert.equal(page.hasAttribute('inert'), true,
        'the page stays inert while the modal is still open');
    assert.equal(page.getAttribute('aria-hidden'), 'true',
        'the page stays hidden from assistive tech while the modal is still open');
    assert.equal(modal.hasAttribute('inert'), false,
        'the dialog released its own mark on the modal');

    closeModal(modal.id);
    assert.equal(page.hasAttribute('inert'), false, 'the page is restored with the last layer');
    assert.equal(page.hasAttribute('aria-hidden'), false);
});

test('closing a modal opened over a dialog keeps the page inert for the dialog', () => {
    const page = makePage();
    const dialog = openDialog({ title: 'Confirm' });
    assert.equal(page.hasAttribute('inert'), true);

    const modal = makeHostModal();
    openModal(modal.id);
    assert.equal(page.hasAttribute('inert'), true);

    closeModal(modal.id);

    assert.equal(page.hasAttribute('inert'), true,
        'the page stays inert while the dialog is still open');
    assert.equal(page.getAttribute('aria-hidden'), 'true');
    assert.equal(dialog.element.hasAttribute('inert'), false,
        'the modal released its own mark on the dialog');

    dialog.close();
    assert.equal(page.hasAttribute('inert'), false);
});
