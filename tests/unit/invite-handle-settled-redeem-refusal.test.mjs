// UX regression: the deep-link handleInviteCode twins re-check, after
// their probe and before confirming, that the code was not parked dead
// and that no redeem of it is in flight. A direct redeem (embed Join
// click, QR scan, join-modal submit through either joinServer twin)
// that SETTLES with a definitive refusal while the probe is in flight
// slips both checks: the redeem claim is already released, and the
// dead-code park is recorded by that redeem's caller only after the
// joinServer twin returns. Resolving the redeem and then the probe in
// the same turn queues the handling's continuation ahead of the direct
// caller's parking continuation, so the handling confirmed -- and on
// confirm spent a second redeem -- on an invite already definitively
// refused. Each twin records that refusal per normalized code, so the
// handling now also takes its own code's settled refusal after the
// probe: a definitive one parks the code and stops (no confirm, no
// second redeem); a non-definitive (transient) one, or a different
// code's settled refusal, still confirms and redeems as before.
// Scalar assertions only; no happy-dom DOM deep-diff.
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
  win.joinServer = joinFromActions;
  resetClaims();
  return state;
}

const VALID = { server_name: 'Srv', server_id: 's1' };
const EXPIRED = { error: { code: 410, message: 'expired' } };

const SETTLED_ORDERS = [
  ['actions redeem settles, parts handle', joinFromActions, handleFromParts, 'XSET1', 'XSET1'],
  ['parts redeem settles, actions handle (link form)', joinFromParts, handleFromActions, 'XSET2', 'https://plexichat.example/invite/XSET2.'],
];

for (const [label, redeem, handle, code, handleForm] of SETTLED_ORDERS) {
  test(`deep link does not confirm or re-redeem a code whose direct redeem settled definitive during the probe (${label})`, async () => {
    const probeGate = deferred();
    const redeemGate = deferred();
    const state = installApi({
      getInviteImpl: () => probeGate.promise,
      joinImpl: () => redeemGate.promise,
    });
    try {
      win.joinServer = redeem;
      const direct = redeem(code);
      const handling = handle(handleForm);
      await tick();
      assert.deepEqual(state.redeems, [code], 'direct redeem is in flight');
      assert.deepEqual(state.probes, [code], 'handling probe is in flight');

      // Settle the direct redeem definitively, then the probe, in the
      // same turn: the twin records the per-code refusal and releases
      // its claim before the direct caller can park the code, and the
      // handling continuation runs ahead of that caller's park.
      redeemGate.resolve(EXPIRED);
      probeGate.resolve(VALID);
      await handling;
      assert.equal(state.confirms, 0, 'no confirm for a code settled definitive during the probe');
      assert.deepEqual(state.redeems, [code], 'no second redeem spent on the settled-refused code');
      assert.equal(feedback.isDeadInviteParked(code), true, 'the settled refusal parks the code');
      assert.match(
        feedback.deadInviteParkingMessage(code) || '',
        /expired/i,
        'the park carries the settled refusal reason',
      );

      assert.equal(await direct, null, 'the direct caller owns the refused result');
    } finally {
      redeemGate.resolve(EXPIRED);
      probeGate.resolve(VALID);
      resetClaims();
    }
  });
}

test('a non-definitive redeem settled during the probe still confirms and redeems', async () => {
  const probeGate = deferred();
  const redeemGate = deferred();
  let joinCalls = 0;
  const state = installApi({
    getInviteImpl: () => probeGate.promise,
    joinImpl: () => {
      joinCalls += 1;
      // Transient refusal first (network class: never definitive),
      // then the handling's own redeem succeeds.
      return joinCalls === 1
        ? redeemGate.promise
        : Promise.resolve({ server_id: 's9' });
    },
  });
  try {
    win.joinServer = joinFromParts;
    const direct = joinFromActions('XTRAN1');
    const handling = handleFromParts('XTRAN1');
    await tick();
    assert.deepEqual(state.redeems, ['XTRAN1'], 'direct redeem is in flight');

    redeemGate.resolve({ error: { code: 0, message: 'Failed to fetch' } });
    probeGate.resolve(VALID);
    await handling;
    assert.equal(state.confirms, 1, 'a transient settled refusal does not block confirmation');
    assert.deepEqual(state.redeems, ['XTRAN1', 'XTRAN1'], 'the handling redeems after the transient refusal');
    assert.equal(feedback.isDeadInviteParked('XTRAN1'), false, 'a transient refusal never parks');
    assert.equal(await direct, null, 'the direct caller owns the transient refusal');
  } finally {
    redeemGate.resolve({ error: { code: 0, message: 'Failed to fetch' } });
    probeGate.resolve(VALID);
    resetClaims();
  }
});

test('a different code settling definitive during the probe does not block this handling', async () => {
  const probeGate = deferred();
  const redeemGate = deferred();
  const state = installApi({
    getInviteImpl: (code) => (code === 'XKEEP9' ? probeGate.promise : Promise.resolve(VALID)),
    joinImpl: (code) => (code === 'XDEAD8' ? redeemGate.promise : Promise.resolve({ server_id: 's8' })),
  });
  try {
    win.joinServer = joinFromActions;
    const direct = joinFromParts('XDEAD8');
    const handling = handleFromParts('XKEEP9');
    await tick();
    assert.deepEqual(state.redeems, ['XDEAD8'], 'other-code redeem is in flight');

    redeemGate.resolve(EXPIRED);
    probeGate.resolve(VALID);
    await handling;
    assert.equal(state.confirms, 1, 'a different code still confirms');
    assert.deepEqual(state.redeems, ['XDEAD8', 'XKEEP9'], 'this code redeems independently');
    assert.equal(feedback.isDeadInviteParked('XKEEP9'), false, 'this code is not parked by the sibling refusal');
    assert.equal(await direct, null, 'the other-code caller owns its refusal');
  } finally {
    redeemGate.resolve(EXPIRED);
    probeGate.resolve(VALID);
    resetClaims();
  }
});
