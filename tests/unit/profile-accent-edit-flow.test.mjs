// Edit-profile accent flow: the native colour input is seeded from the
// current profile value, the hidden field carries what will be saved, and a
// failed save keeps the user's choice (and the previously displayed value)
// rather than silently dropping it. Scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';

const { Window } = await import('happy-dom');

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentUser: { id: 'u1' } };
window.AppState = globalThis.AppState;
window.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');

const toasts = [];
window.showToast = (msg, kind) => { toasts.push({ msg: String(msg), kind: String(kind) }); };
globalThis.showToast = window.showToast;

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
window.PlexiAPI = PlexiAPI;

const { showEditProfileModal } = await import('../../src/js/features/profile.js');
const { PROFILE_DRAFT_FIELD_IDS } = await import('../../src/js/features/profile-draft.js');

function field(id) {
  return document.getElementById(id);
}

async function openForm(profile = {}) {
  PlexiAPI.getUserProfile = async () => ({ profile });
  await showEditProfileModal();
  return document.getElementById('edit-profile-form');
}

function submit(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('the accent fields participate in the unsaved-draft snapshot', () => {
  assert.equal(PROFILE_DRAFT_FIELD_IDS.includes('profile-accent-value'), true);
});

test('the colour input and saved value are seeded from the profile', async () => {
  await openForm({ accent_color: '#A1B2C3' });
  assert.equal(field('profile-accent-value').value, '#a1b2c3');
  assert.equal(field('profile-accent').value, '#a1b2c3');
});

test('an unset accent seeds the default swatch but saves nothing yet', async () => {
  await openForm({});
  assert.equal(field('profile-accent-value').value, '');
  assert.equal(field('profile-accent').value, '#5865f2');
});

test('picking a colour saves the validated hex through the existing flow', async () => {
  const form = await openForm({});
  const calls = [];
  const original = PlexiAPI.updateMyProfile;
  PlexiAPI.updateMyProfile = async (data) => {
    calls.push(data);
    return { success: true };
  };
  try {
    field('profile-accent').value = '#00FF88';
    field('profile-accent').dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(field('profile-accent-value').value, '#00ff88');
    await submit(form);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].accent_color, '#00ff88');
  } finally {
    PlexiAPI.updateMyProfile = original;
  }
});

test('a failed save keeps the chosen accent and the modal open', async () => {
  const form = await openForm({ accent_color: '#112233' });
  const original = PlexiAPI.updateMyProfile;
  PlexiAPI.updateMyProfile = async () => ({
    error: { message: 'nope' },
  });
  try {
    field('profile-accent').value = '#abcdef';
    field('profile-accent').dispatchEvent(new window.Event('input', { bubbles: true }));
    await submit(form);
    assert.equal(field('profile-accent-value').value, '#abcdef');
    assert.equal(
      document.getElementById('edit-profile-modal').classList.contains('hidden'),
      false,
      'a failed save must not close the dialog',
    );
  } finally {
    PlexiAPI.updateMyProfile = original;
  }
});

test('"Use default" clears the saved accent', async () => {
  const form = await openForm({ accent_color: '#112233' });
  const calls = [];
  const original = PlexiAPI.updateMyProfile;
  PlexiAPI.updateMyProfile = async (data) => {
    calls.push(data);
    return { success: true };
  };
  try {
    field('profile-accent-reset').dispatchEvent(
      new window.Event('click', { bubbles: true }),
    );
    assert.equal(field('profile-accent-value').value, '');
    await submit(form);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].accent_color, '');
  } finally {
    PlexiAPI.updateMyProfile = original;
  }
});
