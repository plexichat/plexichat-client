// UX regression: the shared handling claim dedupes handle-vs-handle
// and the shared redeem claim dedupes redeem-vs-redeem, but a deep-link
// handling racing a direct redeem of the same normalized code through
// the other path -- an embed Join click, a QR scan or a join-modal
// submit redeeming via either joinServer twin while handleInviteCode
// (either twin) probes -- still asked the user to confirm a join that
// was already underway. The confirm is the visible duplicate (and the
// redeem it then attempts resolves null against the in-flight claim).
// The handling now re-checks, after the probe and before confirming,
// that no redeem of the same code is in flight (that caller owns the
// toast/selection) and that the code was not parked dead while the
// probe was in flight; a different code still confirms and redeems,
// and once the in-flight redeem settles a fresh handling confirms
// again as before. Scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.AppState = { servers: [], channels: {} };
win.AppState = globalThis.AppState;

const { joinServer: joinFromActions, handleInviteCode: handleFromActions } = await import(
  '../../src/js/modules/servers/server-actions.js'
);
const { joinServer: joinFromParts } = await import(
  '../../src/js/modules/servers/parts/server-membership.js'
);
const { handleInviteCode: handleFromParts } = await import(
  '../../src/js/modules/servers/parts/server-unread-create.js'
);
const feedback = await import(
  '../../src/js/modules/servers/join-button-feedback.js'
);

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function resetClaims() {
  feedback.resetDeadInviteParking();
  if (typeof feedback.resetInviteRedeem === 'function') feedback.resetInviteRedeem();
  if (typeof feedback.resetInviteHandling === 'function') feedback.resetInviteHandling();
  if (typeof feedback.resetSharedInviteProbes === 'function') feedback.resetSharedInviteProbes();
}

function installApi({ getInviteImpl, joinImpl }) {
  const state = { probes: [], confirms: 0, redeems: [], toasts: [], selectCalls: [] };
  const api = {
    getInvite: (code) => { state.probes.push(code); return getInviteImpl(code); },
    joinServer: (code) => { state.redeems.push(code); return joinImpl(code); },
  };
  globalThis.PlexiAPI = api;
  win.PlexiAPI = api;
  globalThis.confirm = () => { state.confirms += 1; return true; };
  win.confirm = globalThis.confirm;
  win.showToast = (message, level) => state.toasts.push({ message, level });
  win.loadServers = async () => {};
  win.selectServer = (id) => { state.selectCalls.push(id); };
  // The handle twins redeem through window.joinServer; either real twin
  // is faithful (they share the redeem claim).
  win.joinServer = joinFromActions;
  resetClaims();
  return state;
}

const VALID = { server_name: 'Srv', server_id: 's1' };

const ORDERS = [
  ['actions redeem in flight, parts handle', joinFromActions, handleFromParts, 'XDUP1', 'XDUP1'],
  ['parts redeem in flight, actions handle (link form)', joinFromParts, handleFromActions, 'XDUP2', 'https://plexichat.example/invite/XDUP2.'],
];

for (const [label, redeem, handle, code, handleForm] of ORDERS) {
  test(`deep link does not confirm a join already redeeming (${label})`, async () => {
    const gate = deferred();
    const state = installApi({
      getInviteImpl: async () => VALID,
      joinImpl: () => gate.promise,
    });
    try {
      const firstRedeem = redeem(code);
      await tick();
      assert.deepEqual(state.redeems, [code], 'direct redeem is in flight');

      win.joinServer = redeem;
      await handle(handleForm);
      assert.equal(state.confirms, 0, 'no duplicate confirm while the redeem is in flight');
      assert.deepEqual(state.redeems, [code], 'the handling spent no second redeem');

      gate.resolve({ server_id: 's1' });
      const result = await firstRedeem;
      assert.equal(result.server_id, 's1', 'the in-flight caller owns the joined result');
      assert.equal(
        state.toasts.filter((t) => t.level === 'success').length,
        1,
        'exactly one joined toast',
      );
      assert.deepEqual(state.selectCalls, ['s1'], 'server selected exactly once');

      // The claims released on settle: a fresh handling confirms and
      // redeems again as before.
      await handle(code);
      assert.equal(state.confirms, 1, 'a later handling confirms once');
      assert.deepEqual(state.redeems, [code, code], 'a later handling redeems again');
    } finally {
      gate.resolve({ server_id: 's1' });
      resetClaims();
    }
  });
}

test('a different code still confirms and redeems while a redeem is in flight', async () => {
  const gate = deferred();
  const state = installApi({
    getInviteImpl: async () => VALID,
    joinImpl: (code) => (code === 'XKEEP1' ? gate.promise : Promise.resolve({ server_id: 's2' })),
  });
  try {
    const inFlight = joinFromActions('XKEEP1');
    await tick();
    assert.deepEqual(state.redeems, ['XKEEP1'], 'first code redeem is in flight');

    win.joinServer = joinFromParts;
    await handleFromParts('XKEEP2');
    assert.equal(state.confirms, 1, 'a different-code handling still confirms');
    assert.deepEqual(state.redeems, ['XKEEP1', 'XKEEP2'], 'the different code redeems concurrently');

    gate.resolve({ server_id: 's1' });
    assert.equal((await inFlight).server_id, 's1', 'the first code still joins');
  } finally {
    gate.resolve({ server_id: 's1' });
    resetClaims();
  }
});

test('a code parked dead while the probe is in flight is not confirmed or redeemed', async () => {
  const gate = deferred();
  const state = installApi({
    getInviteImpl: () => gate.promise,
    joinImpl: async () => ({ server_id: 's3' }),
  });
  try {
    win.joinServer = joinFromActions;
    const handling = handleFromActions('XDEAD9');
    await tick();
    assert.deepEqual(state.probes, ['XDEAD9'], 'the handling probe is in flight');

    // Another path definitively refused this invite and parked it
    // while the deep-link probe above was still pending.
    feedback.parkDeadInvite('XDEAD9', 'This invite has expired. Ask the server owner for a new link.');

    gate.resolve(VALID);
    await handling;
    assert.equal(state.confirms, 0, 'no confirm for an invite parked during the probe');
    assert.deepEqual(state.redeems, [], 'no redeem spent on the parked invite');
    assert.equal(
      state.toasts.some((t) => t.level === 'error' && /expired/.test(t.message)),
      true,
      'the parked reason is shown instead',
    );
  } finally {
    gate.resolve(VALID);
    resetClaims();
  }
});
