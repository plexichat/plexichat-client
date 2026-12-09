// UX regression: the Server Settings Channels-tab "Save Channel Settings"
// handler was the sibling left unguarded by the Overview fix
// (server-overview-save-in-flight). It already caught transport failures,
// but a double click started a second updateServer write with no disabled /
// aria-busy state, so the slower first response could settle last, toast
// success and drop the saved-baseline marker over the newer values.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { currentUser: { id: 'owner-1' }, servers: [], channels: {} };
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

function clickSave() {
  const btn = document.getElementById('save-channel-settings-btn');
  assert.ok(btn, 'the channel settings save button is present');
  btn.dispatchEvent(new win.Event('click', { bubbles: true, cancelable: true }));
  return btn;
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('channel settings save is busy in flight and ignores re-entrant clicks', async () => {
  openServerSettings(SERVER);
  const gate = deferred();
  let calls = 0;
  globalThis.PlexiAPI = {
    updateServer: () => { calls += 1; return gate.promise; },
  };

  const btn = clickSave();
  await tick();

  assert.equal(calls, 1, 'one save request started');
  assert.equal(btn.disabled, true, 'save button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'save button aria-busy in flight');

  // A double click / programmatic dispatch must not start a second write.
  clickSave();
  clickSave();
  await tick();
  assert.equal(calls, 1, 're-entrant clicks are ignored while in flight');

  gate.resolve({ id: '9001' });
  await tick();
  await tick();

  assert.equal(btn.disabled, false, 'save button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');

  // The guard is released on settle, so a later save may start again.
  globalThis.PlexiAPI.updateServer = async () => { calls += 1; return { id: '9001' }; };
  clickSave();
  await tick();
  await tick();
  assert.equal(calls, 2, 'a later save is allowed after settle');
});

test('a rejected channel settings save releases the button', async () => {
  openServerSettings(SERVER);
  toasts.length = 0;
  globalThis.PlexiAPI = {
    updateServer: async () => { throw new Error('network down'); },
  };

  const btn = clickSave();
  await tick();
  await tick();

  assert.equal(btn.disabled, false, 'save button re-enabled after a rejected save');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a rejected save');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is toasted',
  );
});
