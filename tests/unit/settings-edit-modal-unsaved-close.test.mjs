// Regression: the settings profile edit modal (#edit-modal in settings.html)
// is hidden by the generic [data-close] and .modal-overlay handlers in
// settings/forms.js. A user who types a new username/email/password and then
// clicks X, Cancel or the overlay silently loses that text -- no warning, no
// save feedback. A dirty-state guard must block the close unless the user
// confirms the discard, and it must keep no persisted state that could leak
// across an account switch.
//
// Minimal stubs + scalar/boolean assertions only. No happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
const localStorageStub = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); },
  key(i) { return [...store.keys()][i] ?? null; },
  get length() { return store.size; },
};
const AppState = { currentUser: { id: 'user-A' } };
globalThis.localStorage = localStorageStub;
globalThis.window = {
  AppState,
  localStorage: localStorageStub,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.AppState = AppState;
// bootstrap.js (pulled in transitively by lifecycle.js) registers a
// DOMContentLoaded listener at import time; a no-op stub is enough here.
globalThis.document = {
  addEventListener() {},
  removeEventListener() {},
  getElementById() { return null; },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  hidden: false,
};

const {
  DISCARD_MESSAGE,
  captureBaseline,
  isSlotDirty,
  mayDiscard,
  clearAllBaselines,
} = await import('../../src/js/settings/edit-modal-dirty.js');

test('a typed value is detected as an unsaved edit against the captured baseline', () => {
  assert.equal(captureBaseline('edit-modal-input', 'old-name'), true);
  assert.equal(isSlotDirty('edit-modal-input', 'old-name'), false, 'unchanged value is clean');
  assert.equal(isSlotDirty('edit-modal-input', 'new-name'), true, 'edited value is dirty');
  assert.equal(isSlotDirty('edit-modal-input', ''), true, 'cleared value is dirty');
  assert.equal(isSlotDirty('never-captured', 'anything'), false, 'unknown slot is clean');
});

test('closing a dirty modal is blocked unless the user explicitly confirms discard', () => {
  captureBaseline('edit-modal-input', 'old-name');

  assert.equal(
    mayDiscard(true, undefined),
    false,
    'fails closed when no confirmer is available (never discard silently)',
  );
  assert.equal(
    mayDiscard(true, () => false),
    false,
    'cancelling the warning keeps the modal -- unsaved text is preserved',
  );
  assert.equal(
    mayDiscard(true, () => true),
    true,
    'confirming the discard allows the close',
  );
  assert.equal(
    mayDiscard(false, undefined),
    true,
    'a clean modal closes without any warning',
  );
  assert.equal(typeof DISCARD_MESSAGE, 'string');
  assert.equal(DISCARD_MESSAGE.length > 0, true);
});

test('the two edit-modal inputs are tracked independently', () => {
  clearAllBaselines();
  captureBaseline('edit-modal-input', 'old-name');
  captureBaseline('edit-modal-password', '');
  assert.equal(isSlotDirty('edit-modal-input', 'new-name'), true);
  assert.equal(isSlotDirty('edit-modal-password', ''), false, 'password baseline not clobbered');
  assert.equal(isSlotDirty('edit-modal-password', 'typed'), true);
});

test('the dirty guard persists no state that could leak across accounts', () => {
  store.clear();
  captureBaseline('edit-modal-input', 'secret-for-user-A');
  isSlotDirty('edit-modal-input', 'edited');
  mayDiscard(true, () => false);
  assert.equal(store.size, 0, 'no localStorage state is written by the guard');
});

test('an account switch clears in-memory baselines before the next account sees the modal', () => {
  store.clear();
  clearAllBaselines();
  AppState.currentUser = { id: 'user-A' };
  captureBaseline('edit-modal-input', 'user-A-draft');
  assert.equal(isSlotDirty('edit-modal-input', 'changed-by-A'), true);

  // A same-account point-of-use check keeps the draft (no false positive).
  assert.equal(isSlotDirty('edit-modal-input', 'changed-by-A'), true, 'same-account reconcile keeps the draft');

  // Same-tab switch: the guard observes the new owner at its next point of use
  // (and via its window seam) and drops user A's in-memory draft.
  assert.equal(typeof globalThis.window.syncEditModalOwner, 'function');
  AppState.currentUser = { id: 'user-B' };
  globalThis.window.syncEditModalOwner();

  assert.equal(
    isSlotDirty('edit-modal-input', 'changed-by-A'),
    false,
    'user B must not inherit user A in-memory draft baseline',
  );
  assert.equal(
    mayDiscard(isSlotDirty('edit-modal-input', 'whatever'), undefined),
    true,
    'no stale dirty state remains after the switch',
  );
  assert.equal(store.size, 0, 'account switch writes no cross-user persisted state');
});
