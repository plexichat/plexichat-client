/**
 * Usability regression: PATCH /users/@me treats an email or username change as
 * a sensitive credential change and refuses it without the current password,
 * but the Edit dialog hid #current-password for those fields and never sent
 * current_password. The only possible outcome was a server error the user
 * could not resolve from the dialog. The challenge is now shown, marked
 * required and sent for every credential field, and a rejected challenge is
 * linked to #current-password instead of the value field.
 *
 * Scalar/attribute assertions only -- no happy-dom DOM deep-diff (see
 * scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings.html' });
// Node 24 exposes navigator as a getter-only global, so plain assignment throws.
for (const key of ['window', 'document', 'localStorage', 'sessionStorage',
  'navigator', 'location', 'HTMLElement', 'Event']) {
  Object.defineProperty(globalThis, key, {
    value: key === 'window' ? window : window[key], writable: true, configurable: true,
  });
}
globalThis.AppState = { currentUser: { id: 'u1' } };
window.AppState = globalThis.AppState;
window.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');
window.showToast = () => {};
globalThis.showToast = window.showToast;
window.renderSpinner = () => '<span class="spinner"></span>';

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;
const { setCurrentUser } = await import('../../src/js/settings/state.js');
setCurrentUser({ id: 'u1', username: 'alice', email: 'alice@example.com' });

const { showEditModal, handleEditSubmit } = await import(
  '../../src/js/settings/profile/edit.js'
);

function openForm(field) {
  window.document.body.innerHTML = `
    <div id="edit-modal" class="modal hidden">
      <h2 id="edit-modal-title"></h2>
      <form id="edit-form">
        <div class="form-group">
          <label id="edit-label" for="edit-input">Value</label>
          <input type="text" id="edit-input" required aria-required="true">
        </div>
        <div class="form-group hidden" id="password-confirm-group">
          <label for="current-password">Current Password</label>
          <input type="password" id="current-password" autocomplete="current-password">
        </div>
        <div class="error-message" id="edit-error"></div>
        <button type="submit">Save</button>
      </form>
    </div>`;
  const form = window.document.getElementById('edit-form');
  form.addEventListener('submit', handleEditSubmit);
  showEditModal(field);
  return form;
}

async function submit(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  // Let the awaited PlexiAPI.updateMe()/loadUser() settlement run.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
}

function assertLinkedError(input, pattern, label) {
  const error = window.document.getElementById('edit-error');
  assert.match(error.textContent, pattern, `${label}: the message must be actionable`);
  assert.equal(input.getAttribute('aria-invalid'), 'true',
    `${label}: the control must be flagged invalid`);
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('edit-error'), true,
    `${label}: aria-describedby must reference the visible error`);
  assert.equal(window.document.activeElement === input, true,
    `${label}: focus must move to the invalid control`);
}

test('email and username edits ask for the current password; 2FA password does not', () => {
  for (const field of ['email', 'username']) {
    openForm(field);
    assert.equal(
      window.document.getElementById('password-confirm-group').classList.contains('hidden'),
      false,
      `${field} edit must show the current-password challenge`,
    );
    assert.equal(
      window.document.getElementById('current-password').getAttribute('aria-required'),
      'true',
      `${field} edit must expose the challenge as required`,
    );
  }

  openForm('2fa-password');
  assert.equal(
    window.document.getElementById('password-confirm-group').classList.contains('hidden'),
    true,
    'the 2FA password prompt must not duplicate the challenge field',
  );
  assert.equal(
    window.document.getElementById('current-password').hasAttribute('aria-required'),
    false,
    'a hidden challenge must not claim to be required',
  );
});

test('an email update sends the current password with the new address', async () => {
  const form = openForm('email');
  const originalUpdate = PlexiAPI.updateMe;
  const originalGetMe = PlexiAPI.getMe;
  let payload = null;
  PlexiAPI.updateMe = async (data) => { payload = data; return { user: {} }; };
  PlexiAPI.getMe = async () => ({
    user: { id: 'u1', username: 'alice', email: 'new@example.com' },
  });
  try {
    window.document.getElementById('edit-input').value = 'new@example.com';
    window.document.getElementById('current-password').value = 'secret';
    await submit(form);
    assert.equal(payload?.email, 'new@example.com', 'the new address is sent');
    assert.equal(payload?.current_password, 'secret',
      'the server-required current password is sent too');
  } finally {
    PlexiAPI.updateMe = originalUpdate;
    PlexiAPI.getMe = originalGetMe;
  }
});

test('a missing current password blocks the request and links the error to it', async () => {
  const form = openForm('email');
  const original = PlexiAPI.updateMe;
  let calls = 0;
  PlexiAPI.updateMe = async () => { calls += 1; return {}; };
  try {
    window.document.getElementById('edit-input').value = 'new@example.com';
    await submit(form);
    assert.equal(calls, 0, 'no doomed PATCH is issued without the challenge');
    assertLinkedError(
      window.document.getElementById('current-password'),
      /current password/i,
      'missing current password',
    );
    assert.equal(window.document.getElementById('edit-input').hasAttribute('aria-invalid'), false,
      'the new email itself is not the invalid control');
  } finally {
    PlexiAPI.updateMe = original;
  }
});

test('a rejected current password is linked to the challenge field, not the email', async () => {
  const form = openForm('email');
  const original = PlexiAPI.updateMe;
  PlexiAPI.updateMe = async () => ({
    error: { code: 403, message: 'Incorrect current password' },
  });
  try {
    window.document.getElementById('edit-input').value = 'new@example.com';
    window.document.getElementById('current-password').value = 'wrong';
    await submit(form);
    assertLinkedError(
      window.document.getElementById('current-password'),
      /incorrect current password/i,
      '403 response',
    );
    assert.equal(window.document.getElementById('edit-input').hasAttribute('aria-invalid'), false,
      'the email field must not be blamed for a bad password');
  } finally {
    PlexiAPI.updateMe = original;
  }
});
