// UX regression: the deep-link handleInviteCode twins park a code
// whose redeem was definitively refused by taking the one-shot global
// join error (takeJoinError) after their redeem settles. Two handles
// for DIFFERENT codes may run concurrently (the handling claim is
// per-code), and their redeems settle in queue order: the failing
// code's joinServer records its refusal globally, then the sibling
// code's joinServer runs before the failing handle resumes -- a
// success clears the global (setLastJoinError(null)), a different
// definitive refusal overwrites it. The failing handle then took
// null (the dead code was never parked, so a later deep link
// re-probed and re-redeemed it) or took the sibling's refusal (the
// dead code was parked with the wrong reason, and the sibling's own
// handle got null and never parked). Each twin's redeem refusal is
// now recorded per normalized code and the handles take their own
// code's refusal. Scalar assertions only; no happy-dom DOM deep-diff.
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

function resetClaims() {
  feedback.resetDeadInviteParking();
  if (typeof feedback.resetInviteRedeem === 'function') feedback.resetInviteRedeem();
  if (typeof feedback.resetInviteHandling === 'function') feedback.resetInviteHandling();
  if (typeof feedback.resetSharedInviteProbes === 'function') feedback.resetSharedInviteProbes();
}

function installApi(joinImpl) {
  const state = { probes: [], confirms: 0, redeems: [], toasts: [], selectCalls: [] };
  const api = {
    getInvite: async (code) => {
      state.probes.push(code);
      return { server_name: 'Srv', server_id: 's1' };
    },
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

const ORDERS = [
  ['actions handle fails, parts redeem succeeds', handleFromActions, joinFromParts],
  ['parts handle fails, actions redeem succeeds', handleFromParts, joinFromActions],
];

for (const [label, failingHandle, succeedingRedeem] of ORDERS) {
  test(`a concurrent different-code success does not erase a deep link's dead-code park (${label})`, async () => {
    const state = installApi((code) => (code === 'XF1'
      ? Promise.resolve({ error: { code: 410, message: 'expired' } })
      : Promise.resolve({ server_id: 's2' })));
    try {
      // Either real joinServer twin is faithful (shared redeem claim);
      // alternate which twin the failing handle reaches.
      win.joinServer = succeedingRedeem;
      const failing = failingHandle('XF1');
      const succeeding = handleFromParts === failingHandle ? handleFromActions('XOK1') : handleFromParts('XOK1');
      await Promise.all([failing, succeeding]);

      assert.equal(state.confirms, 2, 'both different-code handlings confirmed');
      assert.deepEqual(state.redeems, ['XF1', 'XOK1'], 'both codes redeemed once');
      assert.equal(feedback.isDeadInviteParked('XF1'), true, 'the definitively refused code is parked');
      assert.match(
        feedback.deadInviteParkingMessage('XF1') || '',
        /expired/i,
        'the park carries the refused code\'s own reason',
      );
      assert.equal(feedback.isDeadInviteParked('XOK1'), false, 'the joined code is not parked');

      // The park is observable behaviour: a fresh deep link for the
      // dead code neither re-probes nor re-redeems it.
      const probesBefore = state.probes.length;
      await failingHandle('XF1');
      assert.equal(state.probes.length, probesBefore, 'a fresh handling does not re-probe the parked code');
      assert.deepEqual(state.redeems, ['XF1', 'XOK1'], 'a fresh handling spends no second redeem on the dead code');
    } finally {
      resetClaims();
    }
  });
}

test('concurrent definitive refusals park each deep-linked code with its own reason', async () => {
  const reasons = {
    XF2: { code: 410, message: 'expired' },
    XR2: { code: 'invite_revoked', message: 'revoked' },
  };
  const state = installApi((code) => Promise.resolve({ error: reasons[code] }));
  try {
    win.joinServer = joinFromParts;
    const expired = handleFromActions('XF2');
    const revoked = handleFromParts('XR2');
    await Promise.all([expired, revoked]);

    assert.equal(state.confirms, 2, 'both handlings confirmed');
    assert.deepEqual(state.redeems, ['XF2', 'XR2'], 'both codes redeemed once');
    assert.equal(feedback.isDeadInviteParked('XF2'), true, 'the expired code is parked');
    assert.match(feedback.deadInviteParkingMessage('XF2') || '', /expired/i, 'the expired code keeps its own reason');
    assert.equal(feedback.isDeadInviteParked('XR2'), true, 'the revoked code is parked');
    assert.match(feedback.deadInviteParkingMessage('XR2') || '', /revoked/i, 'the revoked code keeps its own reason');
  } finally {
    resetClaims();
  }
});
