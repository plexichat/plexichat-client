// Usability regression: the settings Edit modal wrote every validation failure
// into a form-level #edit-error banner, so a keyboard or screen-reader user was
// not told which control to correct, and several messages ("Invalid input",
// "Invalid current password") were not actionable. The visible message must now
// be tied to the offending control (aria-invalid + aria-describedby), focused,
// worded as an instruction, and cleared as soon as the field is corrected.
//
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
          <input type="text" id="edit-input" required>
        </div>
        <div class="form-group hidden" id="password-confirm-group">
          <label for="current-password">Current Password</label>
          <input type="password" id="current-password">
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
  // Let the awaited PlexiAPI.updateMe() settlement run before asserting.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function assertLinkedError(input, pattern, label) {
  const error = window.document.getElementById('edit-error');
  assert.ok(error, `${label}: the visible error element must exist`);
  assert.match(error.textContent, pattern, `${label}: the message must be actionable`);
  assert.equal(input.getAttribute('aria-invalid') === 'true', true,
    `${label}: the control must be flagged invalid`);
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('edit-error'), true,
    `${label}: aria-describedby must reference the visible error`);
  assert.equal(
    ids.map((id) => window.document.getElementById(id)).filter(Boolean).includes(error),
    true,
    `${label}: the referenced id must resolve to the visible message`,
  );
  assert.equal(window.document.activeElement === input, true,
    `${label}: focus must move to the invalid control`);
}

test('the visible edit error is an assertive alert, not visible-only text', async () => {
  const form = openForm('username');
  const input = window.document.getElementById('edit-input');
  input.value = '';

  await submit(form);

  const error = window.document.getElementById('edit-error');
  assert.equal(error.getAttribute('role'), 'alert',
    'the inline error must announce itself as an alert');
  assert.equal(error.getAttribute('aria-live'), 'assertive',
    'role=alert must not be downgraded to a polite status message');
  assert.match(error.textContent, /enter a value/i,
    'the visible message must still be shown');
  assert.equal(input.getAttribute('aria-invalid') === 'true', true,
    'the offending control stays flagged');
  assert.equal(
    (input.getAttribute('aria-describedby') || '').split(/\s+/).includes('edit-error'),
    true,
    'the control must still reference the alert',
  );
  assert.equal(window.document.activeElement === input, true,
    'focus must move to the invalid control');
});

test('an empty value links a visible, actionable error to the edit input', async () => {
  const form = openForm('username');
  const input = window.document.getElementById('edit-input');
  input.value = '';

  await submit(form);

  assertLinkedError(input, /enter a value/i, 'empty edit input');
});

test('a missing current password links the error to the password field, not the new password', async () => {
  const form = openForm('password');
  const input = window.document.getElementById('edit-input');
  const current = window.document.getElementById('current-password');
  input.value = 'NewPass9!';
  current.value = '';

  await submit(form);

  assertLinkedError(current, /current password/i, 'missing current password');
  assert.equal(input.hasAttribute('aria-invalid'), false,
    'the new-password field itself is fine and must not be flagged');
});

test('a rejected save explains the fix and stays linked to the right field', async () => {
  const original = PlexiAPI.updateMe;
  PlexiAPI.updateMe = async () => ({ error: { code: 401, message: 'Unauthorized' } });
  try {
    const form = openForm('password');
    const input = window.document.getElementById('edit-input');
    const current = window.document.getElementById('current-password');
    input.value = 'NewPass9!';
    current.value = 'wrong';

    await submit(form);

    assertLinkedError(current, /incorrect current password/i, '401 response');
    assert.equal(
      /invalid input|unauthorized/i.test(window.document.getElementById('edit-error').textContent),
      false,
      'the raw/generic server text must not be shown as the whole explanation',
    );
  } finally {
    PlexiAPI.updateMe = original;
  }
});

test('correcting the field clears the visible message and the aria wiring', async () => {
  const form = openForm('username');
  const input = window.document.getElementById('edit-input');
  input.value = '';

  await submit(form);
  assertLinkedError(input, /enter a value/i, 'empty edit input');

  input.value = 'new-name';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));

  assert.equal(window.document.getElementById('edit-error').textContent, '',
    'the visible error must disappear once the field is corrected');
  assert.equal(input.hasAttribute('aria-invalid'), false,
    'aria-invalid must be removed on correction');
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('edit-error'), false,
    'a stale aria-describedby reference must not be left behind');
});

test('the shipped settings markup labels the edit input it validates', () => {
  const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');
  const label = html.match(/<label\b[^>]*\bid="edit-label"[^>]*>/i);
  assert.ok(label, 'settings.html must contain #edit-label');
  assert.match(label[0], /\bfor="edit-input"/i,
    'the visible label must be associated with the control the error describes');
});
