// UX regression: audited after the server-invite-create and friend-invite
// guards, createChannelInvite() was the sibling create left unguarded. It
// awaited PlexiAPI.createInvite with no disabled / aria-busy state and no
// try/catch, so a double click on the channel context menu's Create Invite
// (or a quick expiry/max-uses change in the shared invite modal) started a
// second create -- a duplicate invite whose code silently replaced the
// first on screen while the first stayed valid -- and a transport
// rejection propagated to fire-and-forget callers with no feedback.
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
  currentInviteCode: null,
  currentInviteServerId: 'server-1',
  currentInviteChannelId: null,
  channels: { '9001': [{ id: '111', name: 'general', channel_type: 'text' }] },
};
win.AppState = globalThis.AppState;
const toasts = [];
win.showToast = (message, level) => toasts.push({ message, level });
win.openModal = () => {};

await import('../../src/js/channels.js');

function setupForm() {
  document.body.innerHTML = `
    <select id="invite-max-age"><option value="86400" selected>1 day</option></select>
    <select id="invite-max-uses"><option value="0" selected>No limit</option></select>
    <input id="invite-link" value="">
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

test('channel invite create is busy in flight and ignores re-entrant calls', async () => {
  const btn = setupForm();
  toasts.length = 0;
  const gate = deferred();
  let calls = 0;
  globalThis.PlexiAPI = {
    createInvite: () => { calls += 1; return gate.promise; },
  };

  const first = win.createChannelInvite('111');
  await tick();

  assert.equal(calls, 1, 'one invite create request started');
  assert.equal(btn.disabled, true, 'generate button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'generate button aria-busy in flight');

  // A double click / programmatic call from any entry point (context
  // menu, Generate button, settings change) must not create a duplicate.
  await win.createChannelInvite('111');
  await win.createChannelInvite('111');
  await tick();
  assert.equal(calls, 1, 're-entrant creates are ignored while in flight');

  gate.resolve({ code: 'CHAN123' });
  await first;
  await tick();

  assert.equal(btn.disabled, false, 'generate button re-enabled after settle');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
  assert.equal(globalThis.AppState.currentInviteCode, 'CHAN123', 'the created code is stored');
  assert.equal(globalThis.AppState.currentInviteChannelId, '111', 'channel scope is recorded');
  assert.equal(globalThis.AppState.currentInviteServerId, null, 'stale server scope is dropped');
  assert.equal(
    document.getElementById('invite-link').value,
    'https://plexichat.example/invite/CHAN123',
    'the created link is displayed',
  );

  // The guard is released on settle, so a later create may start again.
  setupForm();
  globalThis.PlexiAPI.createInvite = async () => { calls += 1; return { code: 'CHAN456' }; };
  await win.createChannelInvite('111');
  await tick();
  assert.equal(calls, 2, 'a later create is allowed after settle');
  assert.equal(globalThis.AppState.currentInviteCode, 'CHAN456', 'the later code replaces the first');
});

test('a refused channel invite create releases the button and stores no code', async () => {
  const btn = setupForm();
  toasts.length = 0;
  globalThis.AppState.currentInviteCode = null;
  globalThis.PlexiAPI = {
    createInvite: async () => ({ error: { message: 'invite limit reached' } }),
  };

  await win.createChannelInvite('111');
  await tick();

  assert.equal(btn.disabled, false, 'generate button re-enabled after a refused create');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a refused create');
  assert.equal(globalThis.AppState.currentInviteCode, null, 'a refused create stores no code');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('invite limit reached')),
    true,
    'the refusal is toasted',
  );
});

test('a rejected channel invite create is toasted, releases the button and does not throw', async () => {
  const btn = setupForm();
  toasts.length = 0;
  globalThis.AppState.currentInviteCode = null;
  globalThis.PlexiAPI = {
    createInvite: async () => { throw new Error('network down'); },
  };

  // Direct callers get a resolved promise, not a propagated rejection.
  await win.createChannelInvite('111');
  await tick();

  assert.equal(btn.disabled, false, 'generate button re-enabled after a transport failure');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a transport failure');
  assert.equal(globalThis.AppState.currentInviteCode, null, 'a failed create stores no code');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is toasted',
  );

  // The guard is released on settle, so a retry may start again.
  globalThis.PlexiAPI.createInvite = async () => ({ code: 'CHAN789' });
  await win.createChannelInvite('111');
  await tick();
  assert.equal(globalThis.AppState.currentInviteCode, 'CHAN789', 'a retry after failure can succeed');
});
