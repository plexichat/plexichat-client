// Regression: showEditProfileModal() reuses a single modal element, but every
// open fired its own `getUserProfile()` request and wrote the reply straight
// into the shared form. Two overlapping opens (close + reopen, or a double
// click) could therefore resolve out of order and let an older profile clobber
// the newer prefill -- and clobber values the user had already typed while the
// request was in flight. The submit handler also had no in-flight guard, so a
// double click sent two concurrent `updateMyProfile()` requests.
//
// Each open now carries a generation token: only the newest request may write
// prefill state, and a submit while another is in flight is ignored.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentUser: { id: 'user-1' } };
window.AppState = globalThis.AppState;
window.escapeCssSelector = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

/** A promise whose resolution is controlled by the test. */
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const profileRequests = [];
const updateRequests = [];

globalThis.PlexiAPI = {
  getUserProfile() {
    const d = deferred();
    profileRequests.push(d);
    return d.promise;
  },
  updateMyProfile(data) {
    const d = deferred();
    updateRequests.push({ data, deferred: d });
    return d.promise;
  },
};
window.PlexiAPI = globalThis.PlexiAPI;

const { showEditProfileModal } = await import('../../src/js/features/profile.js');

function resetModal() {
  document.getElementById('edit-profile-modal')?.remove();
  profileRequests.length = 0;
  updateRequests.length = 0;
}

function submitForm() {
  const form = document.querySelector('#edit-profile-form');
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

test('an older profile response cannot overwrite a newer prefill', async () => {
  resetModal();

  const first = showEditProfileModal();
  const second = showEditProfileModal();
  assert.equal(profileRequests.length, 2, 'two opens issue two loads');

  // The newer (second) response arrives first.
  profileRequests[1].resolve({ profile: { bio: 'fresh bio' } });
  await second;
  assert.equal(document.getElementById('profile-bio').value, 'fresh bio');

  // The older (first) response arrives last: it must be ignored.
  profileRequests[0].resolve({ profile: { bio: 'stale bio' } });
  await first;
  assert.equal(
    document.getElementById('profile-bio').value,
    'fresh bio',
    'a stale response must not overwrite the most recent prefill',
  );
  assert.equal(document.getElementById('edit-profile-modal')._existingSocialLinks.length, 0);
});

test('a single open still prefills normally (generation guard is not over-broad)', async () => {
  resetModal();

  const pending = showEditProfileModal();
  const form = document.querySelector('#edit-profile-form');
  profileRequests[0].resolve({ profile: { bio: 'server old value' } });
  await pending;

  // A single open is allowed to prefill; this just verifies the normal path
  // still works and the generation guard did not disable prefill entirely.
  assert.equal(form.querySelector('#profile-bio').value, 'server old value');
  assert.equal(document.getElementById('edit-profile-modal')._prefilled, true);
});

test('a second submit while one is in flight is ignored', async () => {
  resetModal();

  const opened = showEditProfileModal();
  profileRequests[0].resolve({ profile: {} });
  await opened;

  submitForm();
  submitForm();
  assert.equal(updateRequests.length, 1, 'double-click sent only one update');

  updateRequests[0].deferred.resolve({ status: 'success' });
  await Promise.resolve();

  submitForm();
  assert.equal(updateRequests.length, 2, 'a submit after completion is accepted again');
});
