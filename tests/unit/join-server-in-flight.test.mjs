// UX regression: audited after the server/channel invite-create and
// friend-invite guards, joinServer() (invite redemption in
// server-membership.js) was the sibling invite action left unguarded.
// It awaited PlexiAPI.joinServer with no in-flight guard; its callers
// guard only locally -- the join modal disables its submit button but
// Enter implicit submission can still fire a second submit, the
// in-message buttons go through runJoinRequest which disables only its
// own button, and the QR scanners / deep-link handleInviteCode call it
// directly -- so a cross-entry double submit redeemed the same invite
// twice (spending another use / guess-budget attempt and double-
// toasting / double-selecting), while transport rejections still need
// to propagate to the runJoinRequest / QR network-error handlers.
// Scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = {
  currentUser: { id: 'owner-1' },
  servers: [],
  channels: {},
  relationships: [],
};
win.AppState = globalThis.AppState;
globalThis.showElementLoading = () => {};
const toasts = [];
let loadServersCalls = 0;
const selectCalls = [];
win.showToast = (message, level) => toasts.push({ message, level });
win.loadServers = async () => { loadServersCalls += 1; };
win.selectServer = (id) => { selectCalls.push(id); };

const { joinServer } = await import(
  '../../src/js/modules/servers/parts/server-membership.js'
);
const { takeJoinError } = await import(
  '../../src/js/modules/servers/invite-error.js'
);

function reset() {
  toasts.length = 0;
  loadServersCalls = 0;
  selectCalls.length = 0;
  takeJoinError();
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('a same-code re-entrant join is ignored while the first redeem is in flight', async () => {
  reset();
  const codes = [];
  const gate = deferred();
  globalThis.PlexiAPI = {
    joinServer: (code) => { codes.push(code); return gate.promise; },
  };

  const first = joinServer('CODE1');
  await tick();
  assert.deepEqual(codes, ['CODE1'], 'one redeem request started');

  // A second submit / click / scan for the same code, in bare or link
  // form, must resolve promptly without a second redeem.
  assert.equal(await joinServer('CODE1'), null, 'bare-form duplicate resolves null');
  assert.equal(
    await joinServer('https://plexichat.example/invite/CODE1'),
    null,
    'link-form duplicate resolves null',
  );
  await tick();
  assert.deepEqual(codes, ['CODE1'], 'no duplicate redeem while in flight');

  gate.resolve({ server_id: 's1' });
  const result = await first;
  await tick();
  assert.equal(result.server_id, 's1', 'first caller owns the joined result');
  assert.equal(
    toasts.filter((t) => t.level === 'success').length,
    1,
    'exactly one joined toast',
  );
  assert.equal(loadServersCalls, 1, 'servers reloaded once');
  assert.deepEqual(selectCalls, ['s1'], 'server selected once');

  // The guard is released on settle, so a later redeem may start again.
  globalThis.PlexiAPI.joinServer = async (code) => { codes.push(code); return { server_id: 's2' }; };
  const again = await joinServer('CODE1');
  assert.equal(codes.length, 2, 'a later redeem is allowed after settle');
  assert.equal(again.server_id, 's2', 'the later redeem succeeds');
});

test('different invite codes may redeem concurrently', async () => {
  reset();
  const codes = [];
  const gates = { AAA: deferred(), BBB: deferred() };
  globalThis.PlexiAPI = {
    joinServer: (code) => { codes.push(code); return gates[code].promise; },
  };

  const a = joinServer('AAA');
  const b = joinServer('BBB');
  await tick();
  assert.deepEqual(codes, ['AAA', 'BBB'], 'a different code is not blocked by the first');

  gates.AAA.resolve({ server_id: 'sa' });
  gates.BBB.resolve({ server_id: 'sb' });
  assert.equal((await a).server_id, 'sa', 'first code joins its server');
  assert.equal((await b).server_id, 'sb', 'second code joins its server');
});

test('a refused join releases the guard and records the join error for retry', async () => {
  reset();
  let calls = 0;
  globalThis.PlexiAPI = {
    joinServer: async () => { calls += 1; return { error: { code: 404, message: 'Invite not found' } }; },
  };

  assert.equal(await joinServer('DEAD1'), null, 'a refused join resolves null');
  const recorded = takeJoinError();
  assert.equal(recorded && recorded.code, 404, 'the refusal is recorded for form feedback');
  assert.equal(
    toasts.some((t) => t.level === 'error'),
    true,
    'the refusal is toasted',
  );

  globalThis.PlexiAPI.joinServer = async () => { calls += 1; return { server_id: 's9' }; };
  const retry = await joinServer('DEAD1');
  assert.equal(calls, 2, 'a retry after refusal may redeem again');
  assert.equal(retry.server_id, 's9', 'the retry succeeds');
});

test('a rejected join still propagates and releases the guard for retry', async () => {
  reset();
  let calls = 0;
  globalThis.PlexiAPI = {
    joinServer: async () => { calls += 1; throw new Error('network down'); },
  };

  // runJoinRequest and the QR scanners rely on this rejection reaching
  // their catch paths; the guard must not swallow it.
  await assert.rejects(joinServer('CODE9'), /network down/, 'transport failure propagates');
  assert.equal(calls, 1, 'one redeem attempted');

  globalThis.PlexiAPI.joinServer = async () => { calls += 1; return { server_id: 's7' }; };
  const retry = await joinServer('CODE9');
  assert.equal(calls, 2, 'a retry after transport failure may redeem again');
  assert.equal(retry.server_id, 's7', 'the retry succeeds');
});
