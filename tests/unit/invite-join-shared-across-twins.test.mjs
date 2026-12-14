// UX regression: after claimInviteHandling started sharing one
// in-flight deep-link claim across the two handleInviteCode twins, the
// two joinServer redemption twins (server-actions.js, re-exported via
// modules/servers/__init__.js, and parts/server-membership.js,
// re-exported via servers.js) still kept private per-module sets. A
// concurrent redeem of one normalized code through one twin and a
// duplicate through the sibling -- a QR scan reaching one barrel's
// joinServer racing an embed-button / join-modal redeem through the
// other, or a deep-link confirm redeeming via window.joinServer while
// a direct cross-twin call is in flight -- spent two PlexiAPI.joinServer
// attempts on the same invite (another use / guess-budget charge plus
// double toast / double select). The duplicate may arrive in a
// punctuated or query-carrying form of the same code, which must key
// identically. The redeem claim now lives in join-button-feedback.js,
// keyed by the normalized code like the shared probe, the deep-link
// claim and the dead-invite registry: only the first caller across
// both twins redeems, a different code still proceeds concurrently,
// the claim releases on settle (including transport rejection, which
// still propagates), and a later retry redeems again. Scalar
// assertions only; no happy-dom DOM deep-diff.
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

const { joinServer: fromActions } = await import(
  '../../src/js/modules/servers/server-actions.js'
);
const { joinServer: fromParts } = await import(
  '../../src/js/modules/servers/parts/server-membership.js'
);
const feedback = await import(
  '../../src/js/modules/servers/join-button-feedback.js'
);
const resetRedeem = typeof feedback.resetInviteRedeem === 'function'
  ? () => feedback.resetInviteRedeem()
  : () => {};

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function installApi(joinImpl) {
  const state = { redeems: [], toasts: [], selectCalls: [] };
  const api = {
    joinServer: (code) => { state.redeems.push(code); return joinImpl(code); },
  };
  globalThis.PlexiAPI = api;
  win.PlexiAPI = api;
  win.showToast = (message, level) => state.toasts.push({ message, level });
  win.loadServers = async () => {};
  win.selectServer = (id) => { state.selectCalls.push(id); };
  feedback.resetDeadInviteParking();
  resetRedeem();
  return state;
}

const ORDERS = [
  ['actions first, punctuated parts duplicate', fromActions, fromParts, 'XJOIN1', 'https://plexichat.example/invite/XJOIN1.'],
  ['parts first, query-carrying actions duplicate', fromParts, fromActions, 'XJOIN2', 'XJOIN2?ref=x'],
];

for (const [label, first, duplicate, code, duplicateForm] of ORDERS) {
  test(`cross-twin concurrent redeem spends one attempt (${label})`, async () => {
    const gate = deferred();
    const state = installApi(() => gate.promise);
    try {
      const firstRun = first(code);
      const duplicateRun = duplicate(duplicateForm);
      await tick();

      assert.deepEqual(state.redeems, [code], 'one redeem request across the twins');
      assert.equal(await duplicateRun, null, 'cross-twin duplicate resolves null promptly');

      gate.resolve({ server_id: 's1' });
      const result = await firstRun;
      assert.equal(result.server_id, 's1', 'first caller owns the joined result');
      assert.deepEqual(state.redeems, [code], 'no second redeem after the first settles');
      assert.equal(
        state.toasts.filter((t) => t.level === 'success').length,
        1,
        'exactly one joined toast across the twins',
      );
      assert.deepEqual(state.selectCalls, ['s1'], 'server selected exactly once');

      // The claim released on settle: a later redeem through the other
      // twin starts again.
      const again = await duplicate(code);
      assert.deepEqual(state.redeems, [code, code], 'a later redeem through the sibling twin runs again');
      assert.equal(again.server_id, 's1', 'the later redeem succeeds');
    } finally {
      gate.resolve({ server_id: 's1' });
      resetRedeem();
      feedback.resetDeadInviteParking();
    }
  });
}

test('different codes still redeem concurrently across the twins', async () => {
  const gates = { XJAAA: deferred(), XJBBB: deferred() };
  const state = installApi((code) => gates[code].promise);
  try {
    const a = fromActions('XJAAA');
    const b = fromParts('XJBBB');
    await tick();

    assert.deepEqual(state.redeems, ['XJAAA', 'XJBBB'], 'a different code is not blocked by the other twin');

    gates.XJAAA.resolve({ server_id: 'sa' });
    gates.XJBBB.resolve({ server_id: 'sb' });
    assert.equal((await a).server_id, 'sa', 'first code joins its server');
    assert.equal((await b).server_id, 'sb', 'second code joins its server');
  } finally {
    resetRedeem();
    feedback.resetDeadInviteParking();
  }
});

test('a transport rejection releases the shared claim for a cross-twin retry', async () => {
  let calls = 0;
  const state = installApi(async () => {
    calls += 1;
    if (calls === 1) throw new Error('network down');
    return { server_id: 's7' };
  });
  try {
    // Transport failures still propagate so runJoinRequest / QR network
    // handlers keep their path, whichever twin started the redeem.
    await assert.rejects(fromActions('XJOIN9'), /network down/, 'transport failure propagates');
    const retry = await fromParts('XJOIN9');
    assert.equal(calls, 2, 'a retry through the sibling twin may redeem again');
    assert.equal(retry.server_id, 's7', 'the cross-twin retry succeeds');
    assert.deepEqual(state.redeems, ['XJOIN9', 'XJOIN9'], 'one attempt per settled redeem');
  } finally {
    resetRedeem();
    feedback.resetDeadInviteParking();
  }
});
