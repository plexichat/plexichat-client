// Keyboard regression: #add-passkey-modal was opened with a raw .hidden class
// toggle, so it never entered the shared modal stack. On the settings page
// (which binds setupModalCloseHandlers) Escape did nothing and Tab walked out
// of the dialog. It now opens/closes through openModal()/closeModal().
// Scalar / attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings.html' });
// Node 24 exposes some globals as getter-only, so define instead of assign.
for (const key of ['window', 'document', 'localStorage', 'sessionStorage',
    'navigator', 'location', 'HTMLElement', 'Event', 'KeyboardEvent']) {
    Object.defineProperty(globalThis, key, {
        value: key === 'window' ? window : window[key], writable: true, configurable: true,
    });
}
globalThis.AppState = { currentUser: { id: 'u1' } };
window.AppState = globalThis.AppState;
window.showToast = () => {};
globalThis.showToast = window.showToast;

document.body.innerHTML = `
    <button type="button" id="add-passkey-btn">Add Passkey</button>
    <div id="add-passkey-modal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="add-passkey-modal-title">
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <h2 id="add-passkey-modal-title">Add a Passkey</h2>
            <form id="add-passkey-form">
                <input type="text" id="passkey-device-name">
                <div class="error-message" id="add-passkey-error" role="alert"></div>
                <div class="modal-actions">
                    <button type="button" id="cancel-add-passkey-btn">Cancel</button>
                    <button type="submit" id="add-passkey-submit">Continue</button>
                </div>
            </form>
        </div>
    </div>`;

const { setupModalCloseHandlers } = await import('../../src/js/ui/modal.js');
const { showAddPasskeyModal, hideAddPasskeyModal } = await import(
    '../../src/js/settings/security/passkeys.js'
);

// Mirrors settings/bootstrap.js: the shared Escape/Tab handlers are bound.
setupModalCloseHandlers();

function keydown(key) {
    const event = new window.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
    });
    (document.activeElement || document.body).dispatchEvent(event);
    return event;
}

function open() {
    const trigger = document.getElementById('add-passkey-btn');
    trigger.focus();
    showAddPasskeyModal();
    return { trigger, modal: document.getElementById('add-passkey-modal') };
}

test('opening the add-passkey dialog enters the shared stack and moves focus in', () => {
    const { modal } = open();
    assert.equal(modal.classList.contains('hidden'), false, 'dialog is visible');
    assert.equal(modal.getAttribute('aria-modal'), 'true', 'dialog is modal');
    assert.equal(document.activeElement.id, 'passkey-device-name', 'focus lands on the first field');
});

test('Escape dismisses the add-passkey dialog and restores the opener focus', () => {
    const { trigger, modal } = open();
    keydown('Escape');
    assert.equal(modal.classList.contains('hidden'), true,
        'the stack Escape handler closes the dialog (a raw toggle would stay open)');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the Add Passkey button');
});

test('Tab is trapped inside the add-passkey dialog', () => {
    const { modal } = open();
    const first = document.getElementById('passkey-device-name');
    const last = document.getElementById('add-passkey-submit');
    last.focus();
    const event = keydown('Tab');
    assert.equal(event.defaultPrevented, true, 'the stack trap handles Tab at the boundary');
    assert.equal(document.activeElement === first, true, 'Tab wraps from the last control to the first');
    hideAddPasskeyModal();
    assert.equal(modal.classList.contains('hidden'), true, 'explicit close leaves the dialog hidden');
});
