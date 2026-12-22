// Integration regression: once the settings page binds the shared Escape/Tab
// handlers, #edit-modal is closed by the stack's Escape handler rather than by
// settings/forms.js's local one. The unsaved-changes warning must still run --
// the dialog exposes a `_mayClose` veto that closeModal() consults -- so a
// cancel keeps the typed value instead of silently discarding it.
// Scalar / boolean assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings.html' });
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

let confirmed = false;
let confirmCalls = 0;
window.confirm = (message) => {
    confirmCalls += 1;
    assert.equal(message, 'You have unsaved changes. Discard them?');
    return confirmed;
};

document.body.innerHTML = `
    <div id="edit-modal" class="modal hidden">
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <h2 id="edit-modal-title">Edit</h2>
            <form id="edit-form">
                <label id="edit-label" for="edit-input">Value</label>
                <input type="text" id="edit-input">
                <div class="form-group hidden" id="password-confirm-group">
                    <label for="current-password">Current Password</label>
                    <input type="password" id="current-password">
                </div>
                <div class="error-message" id="edit-error"></div>
                <div class="modal-actions">
                    <button type="button" data-close>Cancel</button>
                    <button type="submit">Save</button>
                </div>
            </form>
        </div>
    </div>`;

const { setupModalCloseHandlers, openModal } = await import('../../src/js/ui/modal.js');
const { setupForms } = await import('../../src/js/settings/forms.js');
const { captureBaseline, clearAllBaselines } = await import(
    '../../src/js/settings/edit-modal-dirty.js'
);

// Mirrors settings/bootstrap.js: stack handlers first, then the forms.
setupModalCloseHandlers();
setupForms();

function openDirty() {
    clearAllBaselines();
    confirmCalls = 0;
    openModal('edit-modal');
    const input = document.getElementById('edit-input');
    input.value = 'old-name';
    captureBaseline('edit-modal-input', input.value);
    captureBaseline('edit-modal-password', '');
    input.value = 'typed-new-name';
    return document.getElementById('edit-modal');
}

function pressEscape() {
    document.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

test('cancelling the discard warning keeps a dirty edit dialog open under the stack', () => {
    const modal = openDirty();
    confirmed = false;
    pressEscape();
    assert.equal(confirmCalls, 1, 'the stack close path asks before discarding');
    assert.equal(modal.classList.contains('hidden'), false, 'the typed value is preserved');
});

test('confirming the discard closes the dirty edit dialog', () => {
    const modal = openDirty();
    confirmed = true;
    pressEscape();
    assert.equal(confirmCalls, 1);
    assert.equal(modal.classList.contains('hidden'), true);
});

test('a clean edit dialog closes on Escape without a warning', () => {
    const modal = openDirty();
    document.getElementById('edit-input').value = 'old-name';
    confirmed = false;
    pressEscape();
    assert.equal(confirmCalls, 0);
    assert.equal(modal.classList.contains('hidden'), true);
});
