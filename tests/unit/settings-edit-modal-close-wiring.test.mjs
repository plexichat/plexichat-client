// Wiring proof: the generic modal close handlers in settings/forms.js must use
// the unsaved-change guard, so clicking X / Cancel / the overlay on a dirty
// #edit-modal does not silently discard a typed value. Scalar/boolean asserts
// only; no happy-dom DOM deep-diff.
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

function classList(initial = []) {
  const classes = new Set(initial);
  return {
    add(c) { classes.add(c); },
    remove(c) { classes.delete(c); },
    contains(c) { return classes.has(c); },
  };
}

function element({ id, handlers = {}, value = '', modal = null, dataset = {} } = {}) {
  return {
    id,
    value,
    dataset,
    classList: classList(),
    handlers,
    addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); },
    closest(sel) { return sel === '.modal' ? modal : null; },
    // The shared closeModal helper's dismissal path (used by forms.js for the
    // Edit dialog) resolves the dialog by id and clears its form/errors. Model
    // those no-ops so the stub actually exercises the real close path instead
    // of leaving the dialog open because getElementById returned null.
    querySelector() { return null; },
    querySelectorAll() { return []; },
    fire(type, event = {}) { (this.handlers[type] || []).forEach((fn) => fn(event)); },
  };
}

const editModal = element({ id: 'edit-modal' });
const editInput = element({ id: 'edit-input', value: 'typed-new-name' });
const editPassword = element({ id: 'current-password', value: '' });
const closeBtn = element({ modal: editModal });
const overlay = element({ modal: editModal });

const AppState = { currentUser: { id: 'user-A' } };
const location = { origin: 'http://localhost', href: 'http://localhost/settings', pathname: '/settings', search: '', hash: '' };
let confirmed;
let confirmCalls = 0;

globalThis.localStorage = localStorageStub;
globalThis.AppState = AppState;
globalThis.location = location;
globalThis.window = {
  AppState,
  localStorage: localStorageStub,
  location,
  PLEXICHAT_CONFIG: {},
  addEventListener() {},
  removeEventListener() {},
  confirm(message) { confirmCalls += 1; assert.equal(message, 'You have unsaved changes. Discard them?'); return confirmed; },
  showToast() {},
};
globalThis.document = {
  hidden: false,
  body: { classList: classList() },
  addEventListener() {},
  removeEventListener() {},
  getElementById(id) {
    // forms.js now dismisses the Edit dialog through closeModal('edit-modal'),
    // which finds the dialog by id. Register it so a confirmed/clean close is
    // observed on the same element the handlers resolve via closest('.modal').
    return { 'edit-modal': editModal, 'edit-input': editInput, 'current-password': editPassword }[id] || null;
  },
  querySelectorAll(selector) {
    if (selector === '[data-close]') return [closeBtn];
    if (selector === '.modal-overlay') return [overlay];
    return [];
  },
  querySelector() { return null; },
};

const { setupForms } = await import('../../src/js/settings/forms.js');
const { captureBaseline, clearAllBaselines } = await import('../../src/js/settings/edit-modal-dirty.js');

function setupDirtyModal() {
  clearAllBaselines();
  editModal.classList.remove('hidden');
  editInput.value = 'old-name';
  editPassword.value = '';
  captureBaseline('edit-modal-input', 'old-name');
  captureBaseline('edit-modal-password', '');
  editInput.value = 'typed-new-name'; // user edits but has not saved
  confirmCalls = 0;
}

test('setupForms binds the generic close handlers', () => {
  setupForms();
  assert.equal((closeBtn.handlers.click || []).length > 0, true);
  assert.equal((overlay.handlers.click || []).length > 0, true);
});

test('canceling the unsaved-change warning keeps the dirty edit modal open', () => {
  setupDirtyModal();
  confirmed = false;
  closeBtn.fire('click');
  assert.equal(confirmCalls, 1, 'the guard asked the user before discarding');
  assert.equal(editModal.classList.contains('hidden'), false, 'modal stays open; typed value is preserved');
});

test('confirming the discard closes the edit modal', () => {
  setupDirtyModal();
  confirmed = true;
  overlay.fire('click');
  assert.equal(confirmCalls, 1);
  assert.equal(editModal.classList.contains('hidden'), true);
});

test('a clean edit modal closes without any warning', () => {
  setupDirtyModal();
  editInput.value = 'old-name'; // revert typed text -> clean
  confirmed = false;
  closeBtn.fire('click');
  assert.equal(confirmCalls, 0, 'no warning for an unchanged form');
  assert.equal(editModal.classList.contains('hidden'), true);
});
