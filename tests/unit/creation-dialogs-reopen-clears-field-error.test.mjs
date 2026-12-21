/**
 * UX regression: the create-server, join-server and add-friend dialogs are
 * static retained forms. A refused submit flags the offending control through
 * the shared field-error helper (aria-invalid, an aria-describedby link to the
 * form error and a correction listener). closeModal() resets the form and
 * blanks the error copy, but it left the flag and the link behind, so the next
 * open -- from any of the many openers (welcome tiles, add-server chooser,
 * mobile sheet, friend list, profile, context menu) -- presented the control
 * as invalid against an empty error region. The shared opener now sweeps that
 * state, keeping unrelated described-by hints intact.
 * Attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://plexichat.example';
let importSeq = 0;

function installGlobals(win) {
  for (const key of ['window', 'document', 'location', 'history', 'localStorage',
    'sessionStorage', 'navigator', 'Event', 'CustomEvent', 'HTMLElement']) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? win : win[key], writable: true, configurable: true,
    });
  }
}

function fixture(win) {
  win.document.body.innerHTML = `
    <div id="create-server-modal" class="modal hidden">
      <form id="create-server-form">
        <input id="server-name" type="text" value="">
        <input id="server-description" type="text" value="">
        <div id="create-server-error" class="error-message"></div>
        <button type="submit">Create Server</button>
      </form>
    </div>
    <div id="join-server-modal" class="modal hidden">
      <form id="join-server-form">
        <input id="invite-code" type="text" value="" aria-describedby="invite-code-hint">
        <p id="invite-code-hint" class="form-help">Invite hint</p>
        <div id="join-server-error" class="error-message"></div>
        <button type="submit">Join Server</button>
      </form>
    </div>
    <div id="add-friend-modal" class="modal hidden">
      <form id="add-friend-form">
        <input id="friend-identifier" type="text" value="" aria-describedby="friend-identifier-hint">
        <p id="friend-identifier-hint" class="form-help">Identifier hint</p>
        <input id="friend-message" type="text" value="">
        <div id="add-friend-error" class="error-message"></div>
        <button type="submit">Add Friend</button>
      </form>
    </div>`;
  win.AppState = { currentServer: null, currentChannel: null, pendingAttachments: [] };
  globalThis.AppState = win.AppState;
  win.showToast = () => {};
  win.renderSpinner = () => '';
  win.createServer = async () => ({ id: 's1' });
  win.sendFriendRequest = async () => true;
  win.joinServer = async () => false;
  win.confirm = () => true;
}

/** @returns {Promise<{win: Window, modal: object}>} */
async function mount() {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  installGlobals(win);
  const modal = await import('../../src/js/ui/modal.js');
  win.openModal = modal.openModal;
  win.closeModal = modal.closeModal;
  importSeq += 1;
  const composer = await import(
    `../../src/js/app/listeners-composer.js?reopen=${importSeq}`);
  installGlobals(win);
  win.openModal = modal.openModal;
  win.closeModal = modal.closeModal;
  composer.setupComposerListeners();
  return { win, modal };
}

async function submit(win, formId) {
  const form = win.document.getElementById(formId);
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** Scalar snapshot of one field's error-association attributes. */
function state(win, fieldId, errorId) {
  const field = win.document.getElementById(fieldId);
  const error = win.document.getElementById(errorId);
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  return {
    invalid: field.getAttribute('aria-invalid') === 'true',
    linked: ids.includes(errorId),
    describedBy: ids,
    text: (error.textContent || '').trim(),
  };
}

const CASES = [
  ['create-server-modal', 'create-server-form', 'server-name', 'create-server-error', null],
  ['join-server-modal', 'join-server-form', 'invite-code', 'join-server-error', 'invite-code-hint'],
  ['add-friend-modal', 'add-friend-form', 'friend-identifier', 'add-friend-error', 'friend-identifier-hint'],
];

for (const [modalId, formId, fieldId, errorId, hintId] of CASES) {
  test(`${modalId}: a refused submit does not survive close and reopen`, async () => {
    const { win } = await mount();
    win.openModal(modalId);
    await submit(win, formId);

    const before = state(win, fieldId, errorId);
    assert.equal(before.invalid, true, 'precondition: the refused submit flags the field');
    assert.equal(before.linked, true, 'precondition: the refused submit links the error copy');
    assert.notEqual(before.text, '', 'precondition: the refused submit shows a reason');

    win.closeModal(modalId);
    win.openModal(modalId);

    const after = state(win, fieldId, errorId);
    assert.equal(after.invalid, false, 'reopened dialog must not keep aria-invalid');
    assert.equal(after.linked, false, 'reopened dialog must drop the stale error link');
    assert.equal(after.text, '', 'reopened dialog has no stale error copy');
    if (hintId) {
      assert.equal(after.describedBy.includes(hintId), true,
        `reopened dialog keeps the static #${hintId} hint`);
    }
  });
}

test('join-server: a refused invite redeem also clears on reopen', async () => {
  const { win } = await mount();
  win.openModal('join-server-modal');
  win.document.getElementById('invite-code').value = 'deadcode';
  await submit(win, 'join-server-form');

  const before = state(win, 'invite-code', 'join-server-error');
  assert.equal(before.invalid, true, 'precondition: the refused redeem flags the field');
  assert.equal(before.linked, true, 'precondition: the refused redeem links the error copy');
  assert.notEqual(before.text, '', 'precondition: the refused redeem shows a reason');

  win.closeModal('join-server-modal');
  win.openModal('join-server-modal');

  const after = state(win, 'invite-code', 'join-server-error');
  assert.equal(after.invalid, false, 'reopened dialog must not keep aria-invalid');
  assert.equal(after.linked, false, 'reopened dialog must drop the stale error link');
  assert.equal(after.text, '', 'reopened dialog has no stale error copy');
  assert.equal(after.describedBy.includes('invite-code-hint'), true,
    'reopened dialog keeps the static invite hint');
});
