// A11y regression (WCAG 3.3.1 / 4.1.2) for the server-settings form: a failed
// submit used to write only a form-level #server-settings-error node, leaving
// the offending control unflagged, unlinked from the message, unfocused and
// still invalid after correction. The shared helper below is the exact
// contract both settings failures use; the source assertions pin the wiring.
//
// Scalar/boolean assertions on attributes and source text only: no happy-dom
// deep diffs. These must fail on the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.Event = win.Event;

const { clearFieldError, flagFieldError } = await import(
  '../../src/js/app/form-field-errors.js?settings-field-error'
);

function mount() {
  document.body.innerHTML = `
    <form id="server-settings-form">
      <input id="edit-server-name" type="text" value="">
      <input id="edit-server-max-reactions" type="number" value="0">
      <div id="server-settings-error" class="error-message"></div>
    </form>`;
}

function state(fieldId, errorId) {
  const field = document.getElementById(fieldId);
  const error = document.getElementById(errorId);
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  return {
    invalid: field.getAttribute('aria-invalid') === 'true',
    linked: ids.includes(errorId),
    text: (error.textContent || '').trim(),
    announced: error.getAttribute('role') === 'alert'
      && error.getAttribute('aria-live') === 'assertive',
    focused: document.activeElement === field,
  };
}

test('a missing server name is flagged, linked, announced and focused', () => {
  mount();
  flagFieldError('edit-server-name', 'server-settings-error', 'Server name is required');

  const s = state('edit-server-name', 'server-settings-error');
  assert.equal(s.text, 'Server name is required', 'the specific reason is visible');
  assert.equal(s.invalid, true, 'the name field must be flagged aria-invalid=true');
  assert.equal(s.linked, true, 'aria-describedby must resolve to the visible error');
  assert.equal(s.announced, true, 'the error must be announced via role=alert');
  assert.equal(s.focused, true, 'focus must move to the first invalid field');
});

test('an out-of-range max-reactions flags its own field, not the name', () => {
  mount();
  document.getElementById('edit-server-name').value = 'My Server';
  flagFieldError('edit-server-max-reactions', 'server-settings-error', 'Max reactions must be 1-100');

  const reactions = state('edit-server-max-reactions', 'server-settings-error');
  const name = state('edit-server-name', 'server-settings-error');
  assert.equal(reactions.invalid, true, 'the max-reactions field must be flagged');
  assert.equal(reactions.linked, true, 'the max-reactions field must reference the error');
  assert.equal(reactions.focused, true, 'focus must move to the max-reactions field');
  assert.equal(name.invalid, false, 'the valid name field must stay unflagged');
});

test('correcting a flagged field clears invalid state, link and copy', () => {
  mount();
  flagFieldError('edit-server-name', 'server-settings-error', 'Server name is required');
  assert.equal(state('edit-server-name', 'server-settings-error').invalid, true,
    'precondition: the field is flagged');

  const field = document.getElementById('edit-server-name');
  field.value = 'My Server';
  field.dispatchEvent(new win.Event('input', { bubbles: true }));

  const cleared = state('edit-server-name', 'server-settings-error');
  assert.equal(cleared.invalid, false, 'aria-invalid must be removed on correction');
  assert.equal(cleared.text, '', 'the inline error must clear on correction');
  assert.equal(cleared.linked, false, 'a stale aria-describedby link must not remain');
});

test('the settings form handler wires both validation failures to their fields', () => {
  const src = readFileSync(
    resolve(REPO, 'src/js/modules/servers/parts/server-settings-ui.js'), 'utf8',
  );
  assert.ok(src.includes("flagFieldError('edit-server-name', 'server-settings-error', 'Server name is required')"),
    'the name failure must flag the name field');
  assert.ok(src.includes("flagFieldError('edit-server-max-reactions', 'server-settings-error', maxReactionsValidation.error)"),
    'the max-reactions failure must flag the max-reactions field');
  assert.ok(src.includes("clearFieldError('edit-server-name', 'server-settings-error')"),
    'prior invalid state must be cleared on a fresh submit/open');
});

test('the channel and join forms wire their failures to the offending fields', () => {
  const src = readFileSync(resolve(REPO, 'src/js/app/listeners-composer.js'), 'utf8');
  assert.ok(src.includes('flagFieldError("channel-name", "create-channel-error", "Channel name is required")'),
    'the channel-name failure must flag the name field');
  // Slowmode is a preset <select> plus a custom number input, so the failure
  // must flag whichever control actually held the rejected value.
  assert.ok(
    /const slowmodeFieldId\s*=\s*slowmodePreset === SLOWMODE_CUSTOM\s*\?\s*"channel-slowmode-custom"\s*:\s*"channel-slowmode"/.test(src),
    'the slowmode failure must resolve the field that held the rejected value',
  );
  assert.ok(
    /flagFieldError\(\s*slowmodeFieldId\s*,\s*"create-channel-error"\s*,\s*slowmodeValidation\.error\s*\)/.test(src),
    'the slowmode failure must flag the slowmode field',
  );
  assert.ok(src.includes('flagFieldError("invite-code", "join-server-error", "Invite code is required")'),
    'the empty invite failure must flag the invite field');
  assert.ok(src.includes('const joinError = takeJoinError();'),
    'the API invite failure must capture the failure reason');
  assert.ok(src.includes('flagFieldError("invite-code", "join-server-error", describeInviteError(joinError))'),
    'the API invite failure must flag the invite field with the specific reason');
});
