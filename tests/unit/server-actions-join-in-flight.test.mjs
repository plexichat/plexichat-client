// UX regression: server-actions.js is the twin invite-redemption path
// (re-exported via modules/servers/__init__.js and installed as
// window.joinServer by that module). Its sibling in
// parts/server-membership.js already carries a per-code in-flight
// guard, added because the join modal (Enter re-submit), the
// in-message buttons (runJoinRequest disables only its own button),
// both QR scanners and the deep-link handler all call joinServer
// directly -- a cross-entry duplicate redeemed the same invite twice,
// spending another use/guess-budget attempt and double-toasting /
// double-selecting. This twin awaited PlexiAPI.joinServer with no
// guard at all. Scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };

const toasts = [];
const selectCalls = [];
let loadServersCalls = 0;
win.showToast = (message, level) => toasts.push({ message, level });
win.loadServers = async () => { loadServersCalls += 1; };
win.selectServer = (id) => { selectCalls.push(id); };

const { joinServer } = await import(
  '../../src/js/modules/servers/server-actions.js'
);
const { takeJoinError } = await import(
  '../../src/js/modules/servers/invite-error.js'
);

function reset() {
  toasts.length = 0;
  selectCalls.length = 0;
  loadServersCalls = 0;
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

test('a same-code re-entrant join via server-actions.js is ignored while in flight', async () => {
  reset();
  const codes = [];
  const gate = deferred();
  globalThis.PlexiAPI = {
    joinServer: (code) => { codes.push(code); return gate.promise; },
  };

  const first = joinServer('CODE1');
  await tick();
  assert.deepEqual(codes, ['CODE1'], 'one redeem request started');

  assert.equal(await joinServer('CODE1'), null, 'bare-form duplicate resolves null');
  assert.equal(
    await joinServer('https://plexichat.example/invite/CODE1'),
    null,
    'link-form duplicate resolves null',
  );
  assert.deepEqual(codes, ['CODE1'], 'no duplicate redeem while in flight');

  gate.resolve({ server_id: 's1' });
  const result = await first;
  assert.equal(result.server_id, 's1', 'first redeem succeeds');
  assert.equal(selectCalls.length, 1, 'server selected exactly once');
  assert.equal(
    toasts.filter((t) => t.level === 'success').length,
    1,
    'exactly one success toast',
  );
});

test('different invite codes may redeem concurrently via server-actions.js', async () => {
  reset();
  const gates = { AAA: deferred(), BBB: deferred() };
  globalThis.PlexiAPI = {
    joinServer: (code) => gates[code].promise,
  };

  const a = joinServer('AAA');
  const b = joinServer('BBB');
  gates.AAA.resolve({ server_id: 'sa' });
  gates.BBB.resolve({ server_id: 'sb' });
  assert.equal((await a).server_id, 'sa', 'first code joins its server');
  assert.equal((await b).server_id, 'sb', 'second code joins its server');
});

test('the guard is released after a refusal and after a transport rejection', async () => {
  reset();
  let calls = 0;
  globalThis.PlexiAPI = {
    joinServer: async () => { calls += 1; return { error: { code: 404, message: 'Invite not found' } }; },
  };
  assert.equal(await joinServer('DEAD1'), null, 'a refused join resolves null');
  assert.equal(calls, 1, 'one redeem attempted');

  globalThis.PlexiAPI.joinServer = async () => { calls += 1; return { server_id: 's9' }; };
  const retry = await joinServer('DEAD1');
  assert.equal(calls, 2, 'a retry after refusal may redeem again');
  assert.equal(retry.server_id, 's9', 'the later redeem succeeds');

  globalThis.PlexiAPI.joinServer = async () => { calls += 1; throw new Error('network down'); };
  await assert.rejects(joinServer('CODE9'), /network down/, 'transport failure propagates');
  assert.equal(calls, 3, 'one redeem attempted for the failing code');

  globalThis.PlexiAPI.joinServer = async () => { calls += 1; return { server_id: 's7' }; };
  const retry2 = await joinServer('CODE9');
  assert.equal(calls, 4, 'a retry after transport failure may redeem again');
  assert.equal(retry2.server_id, 's7', 'the later redeem succeeds');
});
