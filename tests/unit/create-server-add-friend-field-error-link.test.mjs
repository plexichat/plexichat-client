/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): the Create Server and Add Friend forms
 * reported a missing required value only in a form-level error node. The
 * offending control was never flagged aria-invalid, never referenced the
 * visible message via aria-describedby, kept focus on the submit button, and
 * stayed invalid after the user corrected it. The sibling Join Server and
 * Create Channel forms already route through flagFieldError/clearFieldError;
 * these two were left behind in the same listener module.
 *
 * Scalar attribute/text assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://plexichat.example';
const COMPOSER_SOURCE = fs.readFileSync(
    new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8');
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
    <form id="create-server-form">
      <input id="server-name" type="text" value="">
      <input id="server-description" type="text" value="">
      <div id="create-server-error" class="error-message"></div>
      <button type="submit">Create Server</button>
    </form>
    <form id="add-friend-form">
      <input id="friend-identifier" type="text" value="">
      <input id="friend-message" type="text" value="">
      <div id="add-friend-error" class="error-message"></div>
      <button type="submit">Add Friend</button>
    </form>`;
  win.AppState = { currentServer: null, currentChannel: null, pendingAttachments: [] };
  globalThis.AppState = win.AppState;
  win.showToast = () => {};
  win.closeModal = () => {};
  win.openModal = () => {};
  win.renderSpinner = () => '';
  win.createServer = async () => ({ id: 's1' });
  win.sendFriendRequest = async () => true;
}

async function mount() {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  installGlobals(win);
  importSeq += 1;
  const composer = await import(`../../src/js/app/listeners-composer.js?shellerr=${importSeq}`);
  installGlobals(win);
  composer.setupComposerListeners();
  return win;
}

async function submit(win, formId) {
  const form = win.document.getElementById(formId);
  form.querySelector('button[type="submit"]').focus();
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Scalar snapshot of one field's error-association attributes. */
function state(win, fieldId, errorId) {
  const field = win.document.getElementById(fieldId);
  const error = win.document.getElementById(errorId);
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  return {
    invalid: field.getAttribute('aria-invalid') === 'true',
    linked: ids.includes(errorId),
    text: (error.textContent || '').trim(),
    announced: error.getAttribute('role') === 'alert'
      && error.getAttribute('aria-live') === 'assertive',
    focused: win.document.activeElement === field,
  };
}

test('both shell forms route required-field failures through the shared helper', () => {
  assert.ok(COMPOSER_SOURCE.includes('flagFieldError("server-name", "create-server-error"'),
      'create-server must flag its name field');
  assert.ok(COMPOSER_SOURCE.includes('flagFieldError("friend-identifier", "add-friend-error"'),
      'add-friend must flag its identifier field');
  assert.equal(COMPOSER_SOURCE.includes('error.textContent = "Server name is required"'), false,
      'no bare, unannounced server-name error');
  assert.equal(COMPOSER_SOURCE.includes('error.textContent = "User ID is required"'), false,
      'no bare, unannounced friend-identifier error');
  assert.equal(COMPOSER_SOURCE.includes('clearFieldError("server-name", "create-server-error")'), true);
  assert.equal(COMPOSER_SOURCE.includes('clearFieldError("friend-identifier", "add-friend-error")'), true);
});

test('empty server name is flagged, linked, announced and focused', async () => {
  const win = await mount();
  await submit(win, 'create-server-form');
  const s = state(win, 'server-name', 'create-server-error');
  assert.equal(s.text, 'Server name is required', 'the specific reason is visible');
  assert.equal(s.invalid, true, 'the name field must be flagged aria-invalid=true');
  assert.equal(s.linked, true, 'aria-describedby must resolve to the visible error');
  assert.equal(s.announced, true, 'the error must be announced via role=alert');
  assert.equal(s.focused, true, 'focus must move to the invalid field');
});

test('empty friend identifier is flagged, linked, announced and focused', async () => {
  const win = await mount();
  await submit(win, 'add-friend-form');
  const s = state(win, 'friend-identifier', 'add-friend-error');
  assert.equal(s.text, 'User ID is required', 'the specific reason is visible');
  assert.equal(s.invalid, true, 'the identifier field must be flagged');
  assert.equal(s.linked, true, 'aria-describedby must resolve to the visible error');
  assert.equal(s.announced, true, 'the error must be announced via role=alert');
  assert.equal(s.focused, true, 'focus must move to the invalid field');
});

test('correcting either field clears invalid state, link and copy', async () => {
  const win = await mount();
  await submit(win, 'create-server-form');
  await submit(win, 'add-friend-form');
  for (const [fieldId, value] of [['server-name', 'My Server'], ['friend-identifier', 'user-123']]) {
    const field = win.document.getElementById(fieldId);
    field.value = value;
    field.dispatchEvent(new win.Event('input', { bubbles: true }));
  }
  for (const [fieldId, errorId] of [
      ['server-name', 'create-server-error'],
      ['friend-identifier', 'add-friend-error']]) {
    const s = state(win, fieldId, errorId);
    assert.equal(s.invalid, false, `${fieldId}: aria-invalid must be cleared`);
    assert.equal(s.linked, false, `${fieldId}: aria-describedby link must be removed`);
    assert.equal(s.text, '', `${fieldId}: inline error copy must be cleared`);
  }
});
