// Usability/a11y regression: the Settings page never runs
// setupModalCloseHandlers(), so the shared Escape handler that dismisses
// dialogs elsewhere in the app does not exist there. #edit-modal is opened
// through openModal() (which traps Tab inside it), but Escape did nothing:
// a keyboard user could not leave the Change Username / Email / Password
// dialog without reaching for the mouse. Escape must dismiss it through the
// same guarded close path as X / Cancel / the overlay, so a typed value is
// either warned about or preserved.
//
// Scalar/boolean assertions only; no happy-dom DOM deep-diff.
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

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;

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
      <h2 id="edit-modal-title"></h2>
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

const { setupForms } = await import('../../src/js/settings/forms.js');
const { captureBaseline, clearAllBaselines } = await import(
  '../../src/js/settings/edit-modal-dirty.js'
);

setupForms();

function reset({ dirty = false } = {}) {
  const modal = document.getElementById('edit-modal');
  modal.classList.remove('hidden');
  const input = document.getElementById('edit-input');
  const password = document.getElementById('current-password');
  clearAllBaselines();
  input.value = 'old-name';
  password.value = '';
  captureBaseline('edit-modal-input', input.value);
  captureBaseline('edit-modal-password', password.value);
  if (dirty) input.value = 'typed-new-name';
  confirmed = false;
  confirmCalls = 0;
}

function pressEscape() {
  document.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  }));
}

test('Escape dismisses a clean edit dialog', () => {
  reset();
  pressEscape();
  assert.equal(document.getElementById('edit-modal').classList.contains('hidden'), true,
    'Escape must close the dialog');
  assert.equal(confirmCalls, 0, 'a clean dialog closes without a warning');
});

test('Escape on a dirty edit dialog keeps it open when the discard is cancelled', () => {
  reset({ dirty: true });
  pressEscape();
  assert.equal(confirmCalls, 1, 'the unsaved-changes warning is shown');
  assert.equal(document.getElementById('edit-modal').classList.contains('hidden'), false,
    'cancelling the warning preserves the typed value');
});

test('Escape on a dirty edit dialog closes it after the discard is confirmed', () => {
  reset({ dirty: true });
  confirmed = true;
  pressEscape();
  assert.equal(confirmCalls, 1);
  assert.equal(document.getElementById('edit-modal').classList.contains('hidden'), true,
    'confirming the discard dismisses the dialog');
});
