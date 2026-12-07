// A11y regression (WCAG 3.3.1 / 4.1.2): the Create/Edit Channel and Join Server
// forms used to report client-side failures only in a form-level error node.
// The offending control was never flagged aria-invalid, never referenced the
// visible message via aria-describedby, kept focus on the submit button, and
// stayed invalid after the user corrected it.
//
// Scalar/boolean assertions on the rendered ARIA state only: no happy-dom deep
// diffs. These must fail on the unfixed source.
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
    <form id="create-channel-form">
      <input id="channel-name" type="text" value="">
      <select id="channel-type"><option value="text" selected>Text</option><option value="voice">Voice</option></select>
      <input id="channel-topic" type="text" value="">
      <select id="channel-slowmode"></select>
      <input id="channel-slowmode-custom" type="number" value="">
      <input id="channel-receipts" type="checkbox" checked>
      <div id="channel-receipts-group"></div>
      <div id="create-channel-error" class="error-message"></div>
      <button type="submit">Create Channel</button>
    </form>
    <form id="join-server-form">
      <input id="invite-code" type="text" value="">
      <div id="join-server-error" class="error-message"></div>
      <button type="submit">Join Server</button>
    </form>`;
  win.AppState = {
    currentServer: { id: 'srv-1' }, currentChannel: null, pendingAttachments: [],
  };
  globalThis.AppState = win.AppState;
  win.showToast = () => {};
  win.closeModal = () => {};
  win.openModal = () => {};
  win.renderSpinner = () => '';
  win.createChannel = async () => ({ id: 'c1' });
  win.updateChannel = async () => ({ id: 'c1' });
  win.joinServer = async () => ({ id: 's1' });
}

async function loadComposer() {
  importSeq += 1;
  const mod = await import(
    `../../src/js/app/listeners-composer.js?chanerr=${importSeq}`
  );
  return mod;
}

async function submit(win, formId) {
  const form = win.document.getElementById(formId);
  const button = form.querySelector('button[type="submit"]');
  button.focus();
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Scalar snapshot of a field's error association state. */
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

async function mount() {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  installGlobals(win);
  const composer = await loadComposer();
  installGlobals(win);
  composer.setupComposerListeners();
  return win;
}

test('empty channel name is flagged, linked, announced and focused', async () => {
  const win = await mount();
  win.document.getElementById('channel-slowmode').value = '0';

  await submit(win, 'create-channel-form');

  const s = state(win, 'channel-name', 'create-channel-error');
  assert.equal(s.text, 'Channel name is required', 'the specific reason is visible');
  assert.equal(s.invalid, true, 'the name field must be flagged aria-invalid=true');
  assert.equal(s.linked, true, 'aria-describedby must resolve to the visible error');
  assert.equal(s.announced, true, 'the error must be announced via role=alert');
  assert.equal(s.focused, true, 'focus must move to the first invalid field');
});

test('invalid slowmode flags the slowmode field, not the name', async () => {
  const win = await mount();
  win.document.getElementById('channel-name').value = 'general';
  // Out-of-range values can only arrive through the custom field, which is the
  // one that must be flagged.
  win.document.getElementById('channel-slowmode').value = 'custom';
  win.document.getElementById('channel-slowmode-custom').value = '99999';

  await submit(win, 'create-channel-form');

  const slow = state(win, 'channel-slowmode-custom', 'create-channel-error');
  const name = state(win, 'channel-name', 'create-channel-error');
  assert.equal(slow.text.length > 0, true, 'the specific slowmode reason is visible');
  assert.equal(slow.invalid, true, 'the slowmode field must be flagged');
  assert.equal(slow.linked, true, 'the slowmode field must reference the error');
  assert.equal(slow.focused, true, 'focus must move to the slowmode field');
  assert.equal(name.invalid, false, 'the valid name field must stay unflagged');
});

test('correcting a flagged channel name clears invalid state, link and copy', async () => {
  const win = await mount();
  await submit(win, 'create-channel-form');
  assert.equal(state(win, 'channel-name', 'create-channel-error').invalid, true,
    'precondition: the name field is flagged');

  const name = win.document.getElementById('channel-name');
  name.value = 'general';
  name.dispatchEvent(new win.Event('input', { bubbles: true }));

  const cleared = state(win, 'channel-name', 'create-channel-error');
  assert.equal(cleared.invalid, false, 'aria-invalid must be removed on correction');
  assert.equal(cleared.text, '', 'the inline error must clear on correction');
  assert.equal(cleared.linked, false, 'a stale aria-describedby link must not remain');
});

test('empty invite code is flagged, linked, announced and focused', async () => {
  const win = await mount();

  await submit(win, 'join-server-form');

  const s = state(win, 'invite-code', 'join-server-error');
  assert.equal(s.text, 'Invite code is required', 'the specific reason is visible');
  assert.equal(s.invalid, true, 'the invite field must be flagged');
  assert.equal(s.linked, true, 'the invite field must reference the error');
  assert.equal(s.announced, true, 'the error must be announced');
  assert.equal(s.focused, true, 'focus must move to the invite field');
});

test('a failed join links the specific invite reason to the invite field', async () => {
  const { setLastJoinError } = await import('../../src/js/modules/servers/invite-error.js');
  const win = await mount();
  setLastJoinError({ code: 410 });
  win.joinServer = async () => null;
  win.document.getElementById('invite-code').value = 'hT4kLp9';

  await submit(win, 'join-server-form');

  const s = state(win, 'invite-code', 'join-server-error');
  assert.match(s.text, /expired/i, 'the precise API reason is shown, not a catch-all');
  assert.equal(s.invalid, true, 'the invite field must be flagged on API failure');
  assert.equal(s.linked, true, 'the invite field must reference the specific reason');
  assert.equal(s.focused, true, 'focus must move to the invite field');
});

test('resetting the channel modal clears any flagged field state', async () => {
  const win = await mount();
  await submit(win, 'create-channel-form');
  assert.equal(state(win, 'channel-name', 'create-channel-error').invalid, true,
    'precondition: the name field is flagged');

  win.resetCreateChannelModal();

  const cleared = state(win, 'channel-name', 'create-channel-error');
  assert.equal(cleared.invalid, false, 'reset must remove aria-invalid');
  assert.equal(cleared.text, '', 'reset must clear the inline error');
  assert.equal(cleared.linked, false, 'reset must drop the stale describedby link');
});
