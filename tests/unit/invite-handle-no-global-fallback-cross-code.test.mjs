// UX regression: after the per-code redeem-refusal recording landed
// in both deep-link handleInviteCode twins, each handle still fell
// back to the one-shot global join error when its own code had no
// per-code record (`takeInviteRedeemError(code) ?? takeJoinError()`),
// and taking the per-code record left the same refusal sitting in
// the global. A handle whose redeem returns null WITHOUT recording a
// per-code refusal for its code -- the real joinServer twins do
// exactly that when the per-code redeem claim is already held by a
// direct surface (embed button / QR / modal) that started between
// the handle's in-flight check and its redeem -- therefore took
// whatever a DIFFERENT code's earlier definitive refusal had left
// in the global and parked its own (live) code with the sibling's
// reason, stealing the record in the process. The handles must park
// only from their own code's per-code record, and must discard that
// same refusal object from the global so no later surface inherits
// it for an unrelated code. Scalar assertions only; no happy-dom
// DOM deep-diff.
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
const { takeJoinError } = await import(
  '../../src/js/modules/servers/invite-error.js'
);

function resetClaims() {
  feedback.resetDeadInviteParking();
  if (typeof feedback.resetInviteRedeem === 'function') feedback.resetInviteRedeem();
  if (typeof feedback.resetInviteHandling === 'function') feedback.resetInviteHandling();
  if (typeof feedback.resetSharedInviteProbes === 'function') feedback.resetSharedInviteProbes();
  takeJoinError();
}

function installApi(joinImpl) {
  const state = { probes: [], confirms: 0, redeems: [], toasts: [] };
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
  win.selectServer = () => {};
  win.joinServer = joinFromActions;
  resetClaims();
  return state;
}

const ORDERS = [
  ['actions handle parks, parts handle dup-redeems', handleFromActions, handleFromParts, joinFromParts],
  ['parts handle parks, actions handle dup-redeems', handleFromParts, handleFromActions, joinFromActions],
];

for (const [label, parkingHandle, dupHandle, redeemTwin] of ORDERS) {
  test(`a deep link with no per-code refusal does not park its code with a sibling's refusal (${label})`, async () => {
    const state = installApi((code) => (code === 'XREVOKED'
      ? Promise.resolve({ error: { code: 'invite_revoked', message: 'revoked' } })
      : Promise.resolve({ server_id: 's2' })));
    try {
      // Phase 1: a different, definitively refused code is deep-linked
      // and parked through a real join twin.
      win.joinServer = redeemTwin;
      await parkingHandle('XREVOKED');
      assert.equal(feedback.isDeadInviteParked('XREVOKED'), true, 'the revoked code itself is parked');
      assert.match(
        feedback.deadInviteParkingMessage('XREVOKED') || '',
        /revoked/i,
        'the revoked code keeps its own reason',
      );
      assert.equal(
        takeJoinError(),
        null,
        'the parked refusal does not linger in the global for an unrelated surface',
      );

      // Phase 2: this code's handle confirms, but a direct surface
      // redeem claims the code between the handle's in-flight check
      // and its redeem (the confirm dwell), so the real join twin
      // resolves null as a duplicate -- spending no API redeem and
      // recording no per-code refusal for this code. Re-seed the
      // global with the sibling's refusal object first, as an
      // unconsumed legacy record would present.
      const { setLastJoinError } = await import(
        '../../src/js/modules/servers/invite-error.js'
      );
      setLastJoinError({ code: 'invite_revoked', message: 'revoked' });
      win.joinServer = redeemTwin;
      globalThis.confirm = () => {
        state.confirms += 1;
        feedback.claimInviteRedeem('XDUP');
        return true;
      };
      win.confirm = globalThis.confirm;
      await dupHandle('XDUP');
      assert.equal(
        feedback.isDeadInviteParked('XDUP'),
        false,
        'a code with no per-code refusal of its own is not parked with a sibling refusal',
      );
      assert.equal(feedback.deadInviteParkingMessage('XDUP'), null, 'no parking message is recorded for the live code');
      assert.deepEqual(state.redeems, ['XREVOKED'], 'the duplicate redeem spent no API attempt');

      // The sibling's own park is untouched by the duplicate handling.
      assert.equal(feedback.isDeadInviteParked('XREVOKED'), true, 'the revoked code stays parked');
    } finally {
      feedback.releaseInviteRedeem('XDUP');
      resetClaims();
    }
  });
}
