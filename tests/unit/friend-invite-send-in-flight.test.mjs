// UX regression: audited after the webhook-create and server-invite-create
// guards, the friend-invite send was the sibling create left unguarded.
// The Invite button's click handler awaited sendInviteToFriend() with no
// disabled state, so a double click created a second single-use invite,
// DM and invite message; it then unconditionally swapped the label to
// "Sent!" and disabled the button even when the send was refused, and a
// transport rejection propagated with no feedback and no recovery.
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
  servers: [{ id: '9001', name: 'Test Server', member_count: 3, description: '' }],
  channels: { '9001': [{ id: '111', name: 'general', channel_type: 'text' }] },
  relationships: [{ user_id: 'u1', status: 'friend', username: 'Alice', avatar_url: null }],
};
win.AppState = globalThis.AppState;
globalThis.showElementLoading = () => {};
globalThis.getAvatarColor = () => '#5865f2';
const toasts = [];
win.showToast = (message, level) => toasts.push({ message, level });

const { loadFriendsForInvite, sendInviteToFriend } = await import(
  '../../src/js/modules/servers/parts/server-membership.js'
);

async function setupList() {
  document.body.innerHTML = '<div id="friends-invite-list"></div>';
  toasts.length = 0;
  await loadFriendsForInvite('9001');
  const btn = document.querySelector('.invite-friend-btn');
  assert.ok(btn, 'friend invite button rendered');
  return btn;
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

async function ticks(n = 3) {
  for (let i = 0; i < n; i += 1) await tick();
}

test('friend invite send is busy in flight, ignores re-entrant sends, then shows Sent!', async () => {
  const btn = await setupList();
  const gate = deferred();
  const calls = { createInvite: 0, createDM: 0, sendMessage: 0 };
  globalThis.PlexiAPI = {
    createInvite: () => { calls.createInvite += 1; return gate.promise; },
    createDM: async () => { calls.createDM += 1; return { id: 'dm-1' }; },
    sendMessage: async () => { calls.sendMessage += 1; return {}; },
  };

  btn.click();
  await tick();

  assert.equal(calls.createInvite, 1, 'one invite create started');
  assert.equal(btn.disabled, true, 'invite button disabled in flight');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'invite button aria-busy in flight');

  // A double click must not send a duplicate invite + DM + message, and a
  // direct re-entrant call for the same friend is refused by the guard.
  btn.click();
  const reentrant = await sendInviteToFriend('u1', 'Alice', '9001');
  await tick();
  assert.equal(reentrant, false, 're-entrant send reports not sent');
  assert.equal(calls.createInvite, 1, 'no duplicate invite created');

  gate.resolve({ code: 'INV123' });
  await ticks();

  assert.deepEqual(calls, { createInvite: 1, createDM: 1, sendMessage: 1 }, 'exactly one invite, DM and message');
  assert.equal(btn.textContent, 'Sent!', 'label swaps to Sent! only after a real send');
  assert.equal(btn.disabled, true, 'button stays disabled after a successful send');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after settle');
  assert.equal(
    toasts.some((t) => t.level === 'success' && t.message.includes('Invite sent to Alice')),
    true,
    'the successful send is toasted',
  );
});

test('a refused friend invite send does not show Sent! and can be retried', async () => {
  const btn = await setupList();
  let created = 0;
  globalThis.PlexiAPI = {
    createInvite: async () => ({ error: { message: 'invite limit reached' } }),
    createDM: async () => ({ id: 'dm-1' }),
    sendMessage: async () => { created += 1; return {}; },
  };

  btn.click();
  await ticks();

  assert.equal(btn.textContent, 'Invite', 'a refused send is not labelled Sent!');
  assert.equal(btn.disabled, false, 'button re-enabled after a refused send');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a refused send');
  assert.equal(created, 0, 'no message sent after a refused invite create');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('invite limit reached')),
    true,
    'the refusal is toasted',
  );

  // The guard is released on settle, so a retry may start again.
  globalThis.PlexiAPI.createInvite = async () => ({ code: 'INV456' });
  btn.click();
  await ticks();
  assert.equal(btn.textContent, 'Sent!', 'a retry after refusal can succeed');
  assert.equal(created, 1, 'the retry sends exactly one message');
});

test('a rejected friend invite send releases the button, is toasted and does not throw', async () => {
  const btn = await setupList();
  globalThis.PlexiAPI = {
    createInvite: async () => ({ code: 'INV789' }),
    createDM: async () => { throw new Error('network down'); },
    sendMessage: async () => ({}),
  };

  btn.click();
  await ticks();

  assert.equal(btn.textContent, 'Invite', 'a failed send is not labelled Sent!');
  assert.equal(btn.disabled, false, 'button re-enabled after a transport failure');
  assert.equal(btn.getAttribute('aria-busy'), null, 'aria-busy cleared after a transport failure');
  assert.equal(
    toasts.some((t) => t.level === 'error' && t.message.includes('network down')),
    true,
    'the transport failure is toasted',
  );

  // Direct callers get a resolved false, not an unhandled rejection.
  const sent = await sendInviteToFriend('u1', 'Alice', '9001');
  assert.equal(sent, false, 'direct send resolves false on transport failure');
});
