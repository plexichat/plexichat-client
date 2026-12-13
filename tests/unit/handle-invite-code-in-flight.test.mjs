// UX regression: audited after the server-actions.js joinServer guard,
// the two handleInviteCode deep-link twins (server-actions.js and
// parts/server-unread-create.js) were the remaining invite twins with
// no in-flight guard. Each probes the invite (getInvite), asks the
// user to confirm, and only then redeems via window.joinServer --
// whose own per-code guard covers only the redeem await. Two
// concurrent invocations for the same normalized code (a re-fired
// initial-route pass or a duplicate deep-link dispatch) both probed,
// both confirmed, and the second redeemed again after the first had
// already joined, spending another invite use and double-toasting.
// Both twins now carry the same per-code in-flight set as joinServer:
// the duplicate returns promptly, a different code may proceed
// concurrently, and the entry is released in `finally` so a later
// retry works after a refusal or a transport failure. Scalar
// assertions only; no happy-dom DOM deep-diff.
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
const { resetDeadInviteParking } = await import(
  '../../src/js/modules/servers/join-button-feedback.js'
);

const TWINS = [
  ['server-actions.js', fromActions],
  ['server-unread-create.js', fromParts],
];

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function installApi(getInvite) {
  const state = { probes: [], confirms: 0, redeems: [], toasts: [] };
  globalThis.PlexiAPI = {
    getInvite: (code) => { state.probes.push(code); return getInvite(code); },
  };
  globalThis.confirm = () => { state.confirms += 1; return true; };
  win.confirm = globalThis.confirm;
  win.showToast = (message, level) => state.toasts.push({ message, level });
  win.joinServer = async (code) => { state.redeems.push(code); return { server_id: 's1' }; };
  resetDeadInviteParking();
  return state;
}

for (const [label, handleInviteCode] of TWINS) {
  test(`${label}: a concurrent duplicate deep-link handling is ignored while in flight`, async () => {
    const gate = deferred();
    const state = installApi(() => gate.promise);

    const first = handleInviteCode('CODE1');
    const duplicate = handleInviteCode('https://plexichat.example/invite/CODE1');
    await tick();

    assert.deepEqual(state.probes, ['CODE1'], 'only the first caller probes');
    await duplicate;
    assert.equal(state.confirms, 0, 'the duplicate asks for no confirmation');

    gate.resolve({ server_id: 's1', server_name: 'Team' });
    await first;

    assert.deepEqual(state.probes, ['CODE1'], 'no second probe while in flight');
    assert.equal(state.confirms, 1, 'confirmed exactly once');
    assert.deepEqual(state.redeems, ['CODE1'], 'redeemed exactly once');
  });

  test(`${label}: different invite codes may be handled concurrently`, async () => {
    const gates = { AAA: deferred(), BBB: deferred() };
    const state = installApi((code) => gates[code].promise);

    const a = handleInviteCode('AAA');
    const b = handleInviteCode('BBB');
    await tick();
    assert.deepEqual(state.probes, ['AAA', 'BBB'], 'a different code is not blocked by the first');

    gates.AAA.resolve({ server_id: 'sa', server_name: 'A' });
    gates.BBB.resolve({ server_id: 'sb', server_name: 'B' });
    await a;
    await b;
    assert.deepEqual(state.redeems, ['AAA', 'BBB'], 'both codes redeem once');
  });

  test(`${label}: the guard is released after a refusal and after a transport failure`, async () => {
    let mode = 'refuse';
    const state = installApi(async () => {
      if (mode === 'refuse') return { error: { code: 404, message: 'Invite not found' } };
      if (mode === 'throw') throw new Error('network down');
      return { server_id: 's9', server_name: 'Team' };
    });

    await handleInviteCode('DEAD1');
    assert.deepEqual(state.probes, ['DEAD1'], 'one probe attempted for the refusal');
    assert.deepEqual(state.redeems, [], 'a refused probe never redeems');

    mode = 'throw';
    await handleInviteCode('CODE9');
    assert.deepEqual(state.probes, ['DEAD1', 'CODE9'], 'a retry after refusal probes again');
    assert.equal(
      state.toasts.some((t) => t.message === 'Failed to process invite'),
      true,
      'the transport failure is reported',
    );

    mode = 'ok';
    await handleInviteCode('CODE9');
    assert.deepEqual(
      state.probes,
      ['DEAD1', 'CODE9', 'CODE9'],
      'a retry after transport failure probes again',
    );
    assert.deepEqual(state.redeems, ['CODE9'], 'the later handling redeems');
  });
}
