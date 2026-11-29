// A11Y regression: the PlexiStash delete-confirmation dialog is mounted and
// focused via openDeleteDialog(). Dismissing it (Escape, Cancel, confirm or
// backdrop) removed the focused node and dropped keyboard focus to <body>
// with no restoration to the control that opened it. Scalar/attribute
// assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.Event = window.Event;
globalThis.KeyboardEvent = window.KeyboardEvent;

const { openDeleteDialog } = await import('../../src/js/suite/apps/plexistash/dialogs.js');

function openerButton() {
    const btn = document.createElement('button');
    btn.textContent = 'Delete';
    document.body.appendChild(btn);
    btn.focus();
    return btn;
}
function dialogNode() { return document.querySelector('.plexistash-delete-dialog'); }
function confirmBtn() { return document.querySelector('.plexistash-delete-dialog .btn-danger'); }
function cancelBtn() { return document.querySelector('.plexistash-delete-dialog .plexistash-dialog-btn.btn-secondary'); }
function key(el, value) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
}

test('Escape dismissal restores focus to the delete trigger', () => {
    const trigger = openerButton();
    openDeleteDialog({ itemName: 'draft.txt' });
    assert.ok(dialogNode(), 'dialog is mounted');
    assert.equal(document.activeElement !== trigger, true, 'focus moved into dialog on open');
    const confirm = confirmBtn();
    confirm.focus();
    assert.equal(document.activeElement === confirm, true, 'confirm holds focus before dismissal');
    key(confirm, 'Escape');
    assert.equal(dialogNode(), null, 'dialog node removed');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the delete trigger');
    trigger.remove();
});

test('Cancel button restores focus to the original opener', () => {
    const trigger = openerButton();
    openDeleteDialog({ itemName: 'draft.txt' });
    const cancel = cancelBtn();
    cancel.focus();
    cancel.click();
    assert.equal(dialogNode(), null, 'dialog removed');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the delete trigger');
    trigger.remove();
});

test('re-focus while dialog holds focus keeps the original opener', () => {
    const trigger = openerButton();
    const handle = openDeleteDialog({ itemName: 'draft.txt' });
    confirmBtn().focus();
    handle.focus();
    cancelBtn().focus();
    cancelBtn().click();
    assert.equal(document.activeElement === trigger, true, 'focus still returns to the original opener');
    trigger.remove();
});

test('no restoration when the opener is no longer connected', () => {
    const trigger = openerButton();
    openDeleteDialog({ itemName: 'draft.txt' });
    trigger.remove();
    const cancel = cancelBtn();
    cancel.focus();
    cancel.click();
    assert.equal(dialogNode(), null, 'dialog still dismisses');
    assert.equal(document.activeElement !== trigger, true, 'detached opener is not focused');
});
