// Regression: the Bots tab of the reused server-settings modal rebuilds
// #server-bots-list and #server-bot-requests-list on every entry, but the
// bot-request application select (#bot-request-app-select) was only rebuilt
// when the directory load returned at least one bot. On a failed or empty
// directory load the previous visit's options -- including the previous
// selection -- survived the reopen, so a bot request could be submitted for
// an application the directory no longer lists, even though the per-open
// reset had already cleared the field's aria-invalid flag and the
// #bot-request-result copy. The select must rebuild from the (possibly
// empty) directory result on every load, placeholder option included.
//
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Observable stand-in for the global loader decoration: replaces the list
// copy with the loading message, like the real showElementLoading does.
globalThis.showElementLoading = (el, message) => { if (el) el.textContent = message; };
window.showElementLoading = globalThis.showElementLoading;

const A = 'srv-a';
const STALE_ID = 'stale-app-id';
const FRESH_ID = 'fresh-app-id';

globalThis.AppState = window.AppState = {
  currentUser: { id: 'user-a' },
  currentServer: { id: A },
};

globalThis.confirm = () => false;
window.showToast = () => {};
globalThis.PlexiAPI = window.PlexiAPI = {};

// bounded-list.js publishes the keyed renderer the bot lists paint through.
await import('../../src/js/ui/bounded-list.js');
const { loadServerBots } = await import(
  '../../src/js/modules/servers/parts/server-extras.js'
);

window.BoundedList.render = () => {};
window.BoundedList.dispose = () => {};

function reset() {
  AppState.currentUser = { id: 'user-a' };
  AppState.currentServer = { id: A };
  document.body.innerHTML = `
    <div id="server-bots-list"></div>
    <div id="server-bot-requests-list"></div>
    <select id="bot-request-app-select">
      <option value="">Select an application...</option>
      <option value="${STALE_ID}" selected>Stale App</option>
    </select>
  `;
}

function installApi(getBotDirectory) {
  globalThis.PlexiAPI = window.PlexiAPI = {
    getApprovedBots: async () => [],
    getBotRequests: async () => [],
    getBotDirectory,
  };
}

const flush = () => new Promise((r) => { setTimeout(r, 0); });
const select = () => document.getElementById('bot-request-app-select');

test('a failed directory load clears stale app options and selection', async () => {
  reset();
  installApi(async () => ({ error: { message: 'boom' } }));

  await loadServerBots(A);
  await flush();

  assert.equal(select().value, '', 'no stale app may stay selected after a failed directory load');
  assert.equal(
    [...select().options].some((o) => o.value === STALE_ID),
    false,
    'the previous visit\'s app options must not survive a failed directory load',
  );
  assert.equal(select().options.length, 1, 'only the placeholder option may remain');
});

test('an empty directory load clears stale app options and selection', async () => {
  reset();
  installApi(async () => ({ bots: [] }));

  await loadServerBots(A);
  await flush();

  assert.equal(select().value, '', 'no stale app may stay selected after an empty directory load');
  assert.equal(
    [...select().options].some((o) => o.value === STALE_ID),
    false,
    'the previous visit\'s app options must not survive an empty directory load',
  );
});

test('a successful directory load still rebuilds the select', async () => {
  reset();
  installApi(async () => ({ bots: [{ id: FRESH_ID, name: 'Fresh App' }] }));

  await loadServerBots(A);
  await flush();

  assert.equal(select().value, '', 'the placeholder stays selected until the user picks an app');
  assert.equal(
    [...select().options].some((o) => o.value === FRESH_ID),
    true,
    'the freshly loaded app must be selectable',
  );
  assert.equal(
    [...select().options].some((o) => o.value === STALE_ID),
    false,
    'the previous visit\'s app options must not survive a successful load either',
  );
});
