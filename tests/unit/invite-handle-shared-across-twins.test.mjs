// UX regression: after getSharedInviteProbe started sharing one
// in-flight getInvite probe across surfaces, the two handleInviteCode
// deep-link twins (server-actions.js and parts/server-unread-create.js)
// still kept private per-module in-flight guards. A concurrent handling
// of one code through one twin and a duplicate through the other twin
// (a re-fired initial-route pass reaching the sibling dispatch) shared
// the probe -- one probe spent -- but then both callers confirmed and
// both called window.joinServer: two confirm dialogs for one deep link
// and a second redeem attempt after the first had already joined. The
// duplicate may arrive in a punctuated or query-carrying form of the
// same code ("CODE1.", "CODE1?ref=x"), which must key identically. The in-flight
// claim now lives in join-button-feedback.js, keyed by the normalized
// code like the shared probe and the dead-invite registry: only the
// first caller across both twins confirms and redeems, a different
// code still proceeds concurrently, and the claim releases on settle
// so a later retry handles the code again. Scalar assertions only; no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;

const { handleInviteCode: fromActions } = await import(
  '../../src/js/modules/servers/server-actions.js'
);
const { handleInviteCode: fromParts } = await import(
  '../../src/js/modules/servers/parts/server-unread-create.js'
);
const {
  resetDeadInviteParking,
  resetSharedInviteProbes,
} = await import('../../src/js/modules/servers/join-button-feedback.js');

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function installApi(getInvite) {
  const state = { probes: [], confirms: 0, redeems: [], toasts: [] };
  const api = {
    getInvite: (code) => { state.probes.push(code); return getInvite(code); },
  };
  // The twins probe through the bare PlexiAPI global.
  win.PlexiAPI = api;
  globalThis.PlexiAPI = api;
  globalThis.confirm = () => { state.confirms += 1; return true; };
  win.confirm = globalThis.confirm;
  win.showToast = (message, level) => state.toasts.push({ message, level });
  win.joinServer = async (code) => { state.redeems.push(code); return { server_id: 's1' }; };
  win.loadServers = async () => {};
  win.selectServer = () => {};
  resetDeadInviteParking();
  resetSharedInviteProbes();
  return state;
}

const VALID = { server_id: 's1', server_name: 'Team' };

const ORDERS = [
  ['server-actions first, punctuated parts duplicate', fromActions, fromParts, 'XTWIN1', 'https://plexichat.example/invite/XTWIN1.'],
  ['parts first, query-carrying actions duplicate', fromParts, fromActions, 'XTWIN2', 'XTWIN2?ref=x'],
];

for (const [label, first, duplicate, code, duplicateForm] of ORDERS) {
  test(`cross-twin concurrent handling confirms and redeems once (${label})`, async () => {
    const gate = deferred();
    const state = installApi(() => gate.promise);
    try {
      const firstRun = first(code);
      const duplicateRun = duplicate(duplicateForm);
      await tick();

      assert.deepEqual(state.probes, [code], 'one shared probe across the twins');

      gate.resolve(VALID);
      await Promise.all([firstRun, duplicateRun]);

      assert.deepEqual(state.probes, [code], 'no second probe after the shared probe settles');
      assert.equal(state.confirms, 1, 'confirmed exactly once across the twins');
      assert.deepEqual(state.redeems, [code], 'redeemed exactly once across the twins');

      // The claim released on settle: a later handling probes again.
      await duplicate(code);
      assert.deepEqual(state.probes, [code, code], 'a later handling probes again');
      assert.equal(state.confirms, 2, 'the later handling confirms again');
      assert.deepEqual(state.redeems, [code, code], 'the later handling redeems again');
    } finally {
      resetDeadInviteParking();
      resetSharedInviteProbes();
    }
  });
}

test('different codes still proceed concurrently across the twins', async () => {
  const gates = { XAAA: deferred(), XBBB: deferred() };
  const state = installApi((code) => gates[code].promise);
  try {
    const a = fromActions('XAAA');
    const b = fromParts('XBBB');
    await tick();

    assert.deepEqual(state.probes, ['XAAA', 'XBBB'], 'a different code is not blocked by the other twin');

    gates.XAAA.resolve(VALID);
    gates.XBBB.resolve(VALID);
    await Promise.all([a, b]);

    assert.equal(state.confirms, 2, 'each different code confirms once');
    assert.deepEqual(state.redeems, ['XAAA', 'XBBB'], 'each different code redeems once');
  } finally {
    resetDeadInviteParking();
    resetSharedInviteProbes();
  }
});
