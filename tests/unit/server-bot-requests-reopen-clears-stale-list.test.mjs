// Regression: the Bots tab of the reused server-settings modal has two
// lists. loadServerBots() clears the approved-bots list into its loading
// state on every entry, but the pending-requests list (#server-bot-requests-list)
// was only repainted after its own follow-up fetch resolved -- and only on
// success. Reopening the settings (possibly for another server) and entering
// the Bots tab therefore resurfaced the previous server's request rows while
// the load was in flight, and forever when getBotRequests failed: their
// Approve/Deny actions still carry the previous server's id. The requests
// list must clear into loading up front and show its own load error on
// failure, mirroring the approved-bots list.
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
const STALE = 'stale-request-marker';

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
    <div id="server-bot-requests-list">${STALE}</div>
    <select id="bot-request-app-select"></select>
  `;
}

function installApi(getBotRequests) {
  globalThis.PlexiAPI = window.PlexiAPI = {
    getApprovedBots: async () => [],
    getBotRequests,
    getBotDirectory: async () => ({ bots: [] }),
  };
}

const flush = () => new Promise((r) => { setTimeout(r, 0); });
const requestsText = () => document.getElementById('server-bot-requests-list').textContent;

test('a failed bot-requests load replaces the stale rows with its own error', async () => {
  reset();
  installApi(async () => ({ error: { message: 'boom' } }));

  await loadServerBots(A);
  await flush();

  assert.ok(requestsText().includes('Failed to load bot requests'),
    'the requests panel must show its load error');
  assert.equal(requestsText().includes(STALE), false,
    'the previous server request rows must not survive a failed load');
});

test('entering the Bots tab clears stale request rows while the load is in flight', async () => {
  reset();
  let resolveRequests;
  installApi(() => new Promise((r) => { resolveRequests = r; }));

  const pending = loadServerBots(A);
  await flush();

  assert.equal(requestsText().includes(STALE), false,
    'stale request rows must not resurface during the new load');

  resolveRequests([]);
  await pending;
  await flush();

  assert.ok(requestsText().includes('No pending requests.'),
    'a successful empty load still paints its empty state');
});
