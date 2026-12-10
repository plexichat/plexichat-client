// UX regression: the Server Overview "Save Changes" handler had no in-flight
// guard and no error handling. A double click (or Enter while the first save
// was pending) started a second write whose slower response could overwrite
// the newer values, and a thrown transport failure rejected the submit handler
// silently: the button stayed enabled but the user got no feedback at all.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { currentUser: { id: 'owner-1' }, servers: [] };
win.AppState = globalThis.AppState;
win.hasPermission = () => true;
win.loadServers = async () => {};
win.selectServer = () => {};
const toasts = [];
win.showToast = (message, level) => toasts.push({ message, level });
globalThis.loadServerIconByServerId = () => {};
globalThis.renderMenuLoading = () => '';

const { openServerSettings } = await import(
  '../../src/js/modules/servers/parts/server-settings-ui.js'
);

const SERVER = {
  id: '9001',
  name: 'Test Server',
  owner_id: 'owner-1',
  description: '',
  verification_level: 0,
  default_message_notifications: 0,
};

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function submit() {
  const form = document.getElementById('server-settings-form');
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function saveButton() {
  return document.getElementById('save-server-settings-btn')
    || document.querySelector('#server-settings-form button[type="submit"]');
}

test('overview save is busy in flight and ignores re-entrant submits', async () => {
  openServerSettings(SERVER);
  const gate = deferred();
  let calls = 0;
  globalThis.PlexiAPI = {
    updateServer: () => { calls += 1; return gate.promise; },
  };

  submit();
  await tick();

  const btn = saveButton();
  assert.ok(btn, 'the overview save button is addressable');
  assert.equal(calls, 1, 'one save request started');
  assert.equal(btn.disabled, true, 'save button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'save button aria-busy in flight');

  // Enter in a field dispatches submit even while the button is disabled.
  submit();
  submit();
  await tick();
  assert.equal(calls, 1, 're-entrant submits are ignored while in flight');

  gate.resolve({ id: '9001' });
  await tick();
  await tick();

  assert.equal(btn.disabled, false, 'save button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');

  // The guard is released on settle, so a later save may start again.
  globalThis.PlexiAPI.updateServer = async () => { calls += 1; return { id: '9001' }; };
  submit();
  await tick();
  await tick();
  assert.equal(calls, 2, 'a later save is allowed after settle');
});

test('a rejected save is announced and releases the button', async () => {
  openServerSettings(SERVER);
  toasts.length = 0;
  globalThis.PlexiAPI = {
    updateServer: async () => { throw new Error('network down'); },
  };

  submit();
  await tick();
  await tick();

  const btn = saveButton();
  assert.equal(btn.disabled, false, 'save button re-enabled after a rejected save');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a rejected save');
  assert.equal(
    document.getElementById('server-settings-error').textContent,
    'Failed to save server settings: network down',
    'the transport failure is surfaced inline',
  );
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is also toasted',
  );
});
