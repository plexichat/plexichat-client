// UX regression: audited after the Overview / Channels / Role / AutoMod
// (server-automod-save-in-flight) and Webhook
// (webhook-create-in-flight-guard) fixes, createServerInvite() was the
// sibling create left unguarded. It awaited PlexiAPI.createInvite with no
// disabled / aria-busy state and no try/catch, so a double click on the
// invite modal's Generate button (or a re-entrant expiry/max-uses change)
// started a second create -- a duplicate invite whose code silently
// replaced the first on screen while the first stayed valid -- and a
// transport rejection propagated to fire-and-forget callers with no
// feedback. Scalar/attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = {
  currentUser: { id: 'owner-1' },
  channels: { '9001': [{ id: '111', name: 'general', channel_type: 'text' }] },
  relationships: [],
};
win.AppState = globalThis.AppState;
globalThis.showElementLoading = () => {};
const toasts = [];
win.showToast = (message, level) => toasts.push({ message, level });
win.openModal = () => {};

const { createServerInvite } = await import(
  '../../src/js/modules/servers/parts/server-membership.js'
);

function setupForm() {
  document.body.innerHTML = `
    <select id="invite-max-age"><option value="604800" selected>7 days</option></select>
    <select id="invite-max-uses"><option value="0" selected>No limit</option></select>
    <div id="invite-code-value"></div>
    <input id="invite-link" value="">
    <div id="friends-invite-list"></div>
    <button class="invite-tab active" data-tab="code" type="button">Invite Code</button>
    <button class="invite-tab" data-tab="friends" type="button">Friends</button>
    <div class="invite-tab-content active" id="invite-code-tab">code</div>
    <div class="invite-tab-content" id="invite-friends-tab">friends</div>
    <button type="button" id="generate-new-invite-btn">Generate New Invite</button>
  `;
  return document.getElementById('generate-new-invite-btn');
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('server invite create is busy in flight and ignores re-entrant calls', async () => {
  const btn = setupForm();
  toasts.length = 0;
  const gate = deferred();
  let calls = 0;
  globalThis.PlexiAPI = {
    createInvite: () => { calls += 1; return gate.promise; },
  };

  const first = createServerInvite('9001');
  await tick();

  assert.equal(calls, 1, 'one invite create request started');
  assert.equal(btn.disabled, true, 'generate button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'generate button aria-busy in flight');

  // A double click / programmatic dispatch from any entry point (menu,
  // Generate button, settings change) must not create a duplicate invite.
  await createServerInvite('9001');
  await createServerInvite('9001');
  await tick();
  assert.equal(calls, 1, 're-entrant creates are ignored while in flight');

  gate.resolve({ code: 'ABC123' });
  await first;
  await tick();
  await tick();

  assert.equal(btn.disabled, false, 'generate button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
  assert.equal(globalThis.AppState.currentInviteCode, 'ABC123', 'the created code is stored');

  // The guard is released on settle, so a later create may start again.
  setupForm();
  globalThis.PlexiAPI.createInvite = async () => { calls += 1; return { code: 'DEF456' }; };
  await createServerInvite('9001');
  await tick();
  await tick();
  assert.equal(calls, 2, 'a later create is allowed after settle');
  assert.equal(globalThis.AppState.currentInviteCode, 'DEF456', 'the later code replaces the first');
});

test('a refused server invite create releases the button', async () => {
  const btn = setupForm();
  toasts.length = 0;
  globalThis.PlexiAPI = {
    createInvite: async () => ({ error: { message: 'invite limit reached' } }),
  };

  await createServerInvite('9001');
  await tick();

  assert.equal(btn.disabled, false, 'generate button re-enabled after a refused create');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a refused create');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('invite limit reached')),
    true,
    'the refusal is toasted',
  );
});

test('a rejected server invite create releases the button and is toasted', async () => {
  const btn = setupForm();
  toasts.length = 0;
  globalThis.PlexiAPI = {
    createInvite: async () => { throw new Error('network down'); },
  };

  await createServerInvite('9001');
  await tick();

  assert.equal(btn.disabled, false, 'generate button re-enabled after a rejected create');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a rejected create');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is toasted',
  );
});
