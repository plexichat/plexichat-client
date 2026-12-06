// Pending setting writes are coalesced in module-level maps in ui/theme.js and
// flushed by a debounce timer (or on pagehide). Those maps survive a logout /
// in-tab account switch while window.PlexiAPI is re-pointed to the new
// account's session. Without an owner guard a write queued by user A can be
// applied after user B is current, leaking A's setting into B's account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const AppState = { currentUser: null };
globalThis.AppState = AppState;
window.AppState = AppState;

const theme = await import('../../src/js/ui/theme.js');

// window.PlexiAPI is re-pointed on account switch; read the live account at
// call time so a late write records which session actually applied it.
let currentAccount = 'none';
const kvCalls = [];
const messagingCalls = [];
// Lets a single test hold the server's answer so a write can be 'in flight'
// while the user changes something else.
let holdNextWrite = false;
let releaseHeldWrite = null;
window.PlexiAPI = {
  setSetting: async (key, value) => {
    kvCalls.push({ account: currentAccount, key, value });
    if (holdNextWrite) {
      holdNextWrite = false;
      await new Promise((resolve) => { releaseHeldWrite = resolve; });
    }
    return { success: true };
  },
  updateMessagingSettings: async (data) => {
    messagingCalls.push({ account: currentAccount, data });
    return { success: true };
  },
};

function signInAs(id) {
  currentAccount = id;
  AppState.currentUser = { id };
}

function reset() {
  theme.resetPendingSettingSyncs();
  kvCalls.length = 0;
  messagingCalls.length = 0;
  holdNextWrite = false;
  releaseHeldWrite = null;
}

const tick = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

test('a debounced write queued by user A is not applied after switching to B', async () => {
  reset();
  signInAs('user-a');
  const outcome = theme.syncSettingToCloud('theme', 'secret-from-a', 20);
  // Account switches before the debounce fires.
  signInAs('user-b');
  const result = await outcome;

  assert.equal(result.ok, false, 'the queued write must be dropped, not reported as persisted');
  assert.deepEqual(kvCalls, [], 'user A value must never be written under user B');
});

test('an explicit flush does not apply user A writes under user B', () => {
  reset();
  signInAs('user-a');
  theme.syncSettingToCloud('theme', 'secret-from-a', 5000);
  const outcomeB = theme.syncSettingToCloud('font_size', '15', 5000);

  signInAs('user-b');
  theme.flushPendingSettingSyncs();

  // Neither A's queued write nor the write queued before the switch (still
  // owned by A) may reach B's session.
  assert.deepEqual(kvCalls, []);
  assert.equal(currentAccount, 'user-b');
  void outcomeB;
});

test('user B writes still flush after an abandoned user A write was dropped', async () => {
  reset();
  signInAs('user-a');
  theme.syncSettingToCloud('theme', 'secret-from-a', 5000);

  signInAs('user-b');
  const okB = theme.syncSettingToCloud('theme', 'b-theme', 20);
  const result = await okB;

  assert.equal(result.ok, true);
  assert.deepEqual(kvCalls, [{ account: 'user-b', key: 'theme', value: 'b-theme' }]);
});

// The regression this pins: an appearance change was dispatched (debounce
// fired, request outstanding) and the user then changed a second appearance
// control. The flush deletes the queued value and its owner before the answer
// arrives, so the second change's _dropStaleSettingSyncs pass saw owner
// `undefined` on the in-flight key, read it as an account switch and settled
// the write as cancelled. The handler that awaits that promise then reverted
// the theme (or accent) the user had just picked.
test('a change to one setting does not cancel a write already in flight for another', async () => {
  reset();
  signInAs('user-a');
  holdNextWrite = true;
  const themeOutcome = theme.syncSettingToCloud('theme', 'forest', 10);
  // Let the debounce fire: the theme write is now dispatched and awaiting the
  // server, with no queued value left to classify.
  await tick(60);
  assert.equal(kvCalls.length, 1, 'the theme write should be in flight');
  assert.equal(typeof releaseHeldWrite, 'function');

  const accentOutcome = theme.syncSettingToCloud('accent', '#f97316', 10);
  await tick(60);
  releaseHeldWrite();

  const [themeResult, accentResult] = await Promise.all([themeOutcome, accentOutcome]);
  assert.equal(themeResult.ok, true, 'the in-flight write must settle with its own outcome');
  assert.equal(themeResult.refused, undefined);
  assert.equal(accentResult.ok, true);
  assert.deepEqual(
    kvCalls.map((call) => [call.key, call.value]),
    [['theme', 'forest'], ['accent', '#f97316']],
    'both values must reach the server, in the order the user set them',
  );
});

test('same-account writes still flush normally', async () => {
  reset();
  signInAs('user-a');
  const outcome = theme.syncSettingToCloud('font_size', '13', 20);
  const result = await outcome;

  assert.equal(result.ok, true);
  assert.deepEqual(kvCalls, [{ account: 'user-a', key: 'font_size', value: '13' }]);
});

test('messaging-setting writes are owner-scoped too', async () => {
  reset();
  signInAs('user-a');
  const outcome = theme.syncSettingToCloud('read_receipts_enabled', true, 20);
  signInAs('user-b');
  const result = await outcome;

  assert.equal(result.ok, false);
  assert.deepEqual(messagingCalls, [], 'user A messaging setting must not reach user B');
});

test('resetPendingSettingSyncs settles waiters with a failure', async () => {
  reset();
  signInAs('user-a');
  const outcome = theme.syncSettingToCloud('theme', 'x', 5000);
  theme.resetPendingSettingSyncs();
  const result = await outcome;

  assert.equal(result.ok, false);
  assert.deepEqual(kvCalls, []);
  // give any orphaned timer a chance to fire before the test ends
  await tick(5);
  assert.deepEqual(kvCalls, []);
});
