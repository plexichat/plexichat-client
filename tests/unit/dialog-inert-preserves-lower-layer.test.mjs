// Regression: inertDialogSiblings() used to restore by blindly removing
// inert / aria-hidden from every sibling it had marked. When a lower layer
// (the shared modal stack, or a dialog that was already protected) owned the
// same attributes, closing the ad-hoc dialog handed the page back to keyboard
// and screen-reader users while that lower layer was still open.
//
// Assertions are scalar / attribute based only -- never deep-diff a happy-dom
// tree.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { inertDialogSiblings, DIALOG_INERT_MARKER } = await import(
    '../../src/js/ui/dialog-inert.js'
);
const { openModal, closeModal, setupModalCloseHandlers } = await import(
    '../../src/js/ui/modal.js'
);
setupModalCloseHandlers();

function resetDom() {
    document.querySelectorAll('.modal[id]').forEach((modal) => closeModal(modal.id));
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

function el(tag, attrs = {}) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
}

test('restore keeps inert / aria-hidden that was already set by a lower layer', () => {
    resetDom();
    const page = el('div', { id: 'page' });
    page.setAttribute('inert', '');
    page.setAttribute('aria-hidden', 'true');
    const adHocDialog = el('div', { class: 'adhoc-dialog' });
    document.body.append(page, adHocDialog);

    const restore = inertDialogSiblings(adHocDialog);
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), true, 'helper marks the sibling');
    restore();

    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false, 'marker is released');
    assert.equal(page.hasAttribute('inert'), true, 'pre-existing inert must survive restore');
    assert.equal(page.getAttribute('aria-hidden'), 'true',
        'pre-existing aria-hidden must survive restore');
});

test('restore puts back the exact prior aria-hidden value', () => {
    resetDom();
    const page = el('div', { id: 'page', 'aria-hidden': 'false' });
    const adHocDialog = el('div', { class: 'adhoc-dialog' });
    document.body.append(page, adHocDialog);

    inertDialogSiblings(adHocDialog)();

    assert.equal(page.hasAttribute('inert'), false, 'inert added by the helper is removed');
    assert.equal(page.hasAttribute('aria-hidden'), true, 'the attribute itself was restored');
    assert.equal(page.getAttribute('aria-hidden'), 'false', 'the prior value is restored verbatim');
});

test('closing an ad-hoc dialog keeps the page inert for an open modal', () => {
    resetDom();
    const page = el('div', { id: 'page' });
    const modal = el('div', { id: 'host-modal', class: 'modal' });
    const content = el('div', { class: 'modal-content' });
    const inside = el('button', { type: 'button' });
    content.appendChild(inside);
    modal.appendChild(content);
    document.body.append(page, modal);

    openModal('host-modal');
    assert.equal(page.hasAttribute('inert'), true, 'the modal owns the background');

    const adHocDialog = el('div', { class: 'adhoc-dialog' });
    document.body.appendChild(adHocDialog);
    const restore = inertDialogSiblings(adHocDialog);
    assert.equal(modal.hasAttribute('inert'), true,
        'the modal is background while the ad-hoc dialog is open');
    restore();

    assert.equal(page.hasAttribute('inert'), true,
        'the page stays inert while the modal is still open');
    assert.equal(page.getAttribute('aria-hidden'), 'true',
        'the page stays hidden from assistive tech while the modal is still open');
    assert.equal(modal.hasAttribute('inert'), false,
        'the modal is topmost again and interactive');

    closeModal('host-modal');
    assert.equal(page.hasAttribute('inert'), false, 'the page is restored with the last layer');
    assert.equal(page.hasAttribute('aria-hidden'), false);
});
