// UX regression: the Server Settings Webhooks-tab "Create Webhook" handler
// was the sibling create left unguarded after the Overview, Channels, Role
// and AutoMod (server-automod-save-in-flight) fixes. createServerWebhook()
// awaited the create with no disabled / aria-busy state, so a double click
// started a second create -- a duplicate webhook (with a second secret) --
// and a transport rejection propagated silently with no feedback.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = {
  currentUser: { id: 'owner-1' },
  currentServer: { id: '9001' },
  servers: [],
  channels: { '9001': [{ id: '111', name: 'general', channel_type: 'text' }] },
};
win.AppState = globalThis.AppState;
globalThis.showElementLoading = () => {};
const toasts = [];
win.showToast = (message, level) => toasts.push({ message, level });

const { createServerWebhook } = await import(
  '../../src/js/modules/servers/parts/server-settings-data.js'
);

function setupForm() {
  document.body.innerHTML = `
    <select id="webhook-channel-select"><option value="111" selected>#general</option></select>
    <input id="webhook-name-input" value="Deploy Hook">
    <input id="webhook-avatar-input" value="">
    <input type="checkbox" id="webhook-require-signed-input">
    <div id="webhook-create-error"></div>
    <div id="webhook-create-result"></div>
    <div id="server-webhooks-list"></div>
    <button type="button" id="create-webhook-btn">Create Webhook</button>
  `;
  return document.getElementById('create-webhook-btn');
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('webhook create is busy in flight and ignores re-entrant calls', async () => {
  const btn = setupForm();
  toasts.length = 0;
  const gate = deferred();
  let calls = 0;
  globalThis.PlexiAPI = {
    createWebhook: () => { calls += 1; return gate.promise; },
    getServerWebhooks: async () => [],
  };

  const first = createServerWebhook('9001');
  await tick();

  assert.equal(calls, 1, 'one create request started');
  assert.equal(btn.disabled, true, 'create button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'create button aria-busy in flight');

  // A double click / programmatic dispatch must not create a duplicate.
  await createServerWebhook('9001');
  await createServerWebhook('9001');
  await tick();
  assert.equal(calls, 1, 're-entrant creates are ignored while in flight');

  gate.resolve({});
  await first;
  await tick();
  await tick();

  assert.equal(btn.disabled, false, 'create button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
  assert.equal(
    toasts.some((t) => t.level === 'success' && t.message.includes('created')),
    true,
    'the successful create is toasted',
  );

  // The guard is released on settle, so a later create may start again.
  // (The successful create cleared the name input, so rebuild the form.)
  setupForm();
  globalThis.PlexiAPI.createWebhook = async () => { calls += 1; return {}; };
  await createServerWebhook('9001');
  await tick();
  await tick();
  assert.equal(calls, 2, 'a later create is allowed after settle');
});

test('a refused webhook create releases the button', async () => {
  const btn = setupForm();
  toasts.length = 0;
  globalThis.PlexiAPI = {
    createWebhook: async () => ({ error: { message: 'name taken' } }),
    getServerWebhooks: async () => [],
  };

  await createServerWebhook('9001');
  await tick();

  assert.equal(btn.disabled, false, 'create button re-enabled after a refused create');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a refused create');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('name taken')),
    true,
    'the refusal is toasted',
  );
});

test('a rejected webhook create releases the button and is toasted', async () => {
  const btn = setupForm();
  toasts.length = 0;
  globalThis.PlexiAPI = {
    createWebhook: async () => { throw new Error('network down'); },
    getServerWebhooks: async () => [],
  };

  await createServerWebhook('9001');
  await tick();

  assert.equal(btn.disabled, false, 'create button re-enabled after a rejected create');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a rejected create');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is toasted',
  );
});
