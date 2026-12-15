// Regression: loadServerBots put both reused lists into their loading
// state up front, but rebuilt #bot-request-app-select only after the
// approved-bots, bot-requests and directory fetches had all resolved.
// While that sequence was in flight -- and forever after, if any fetch
// rejected the way a transport failure does (request() throws instead
// of resolving to {error}) -- the previous visit's app options and
// selection stayed live in the reused select and could be submitted
// from the reopened Bots tab. The select must drop to its placeholder
// option as soon as the load starts, like the webhook channel select
// and the two lists already do, and stay there when a fetch rejects.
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

function installApi(overrides) {
  globalThis.PlexiAPI = window.PlexiAPI = {
    getApprovedBots: async () => [],
    getBotRequests: async () => [],
    getBotDirectory: async () => ({ bots: [] }),
    ...overrides,
  };
}

const select = () => document.getElementById('bot-request-app-select');

function assertStaleCleared(context) {
  assert.equal(select().value, '', `${context}: no stale app may stay selected`);
  assert.equal(
    [...select().options].some((o) => o.value === STALE_ID),
    false,
    `${context}: the previous visit's app options must not survive`,
  );
  assert.equal(select().options.length, 1, `${context}: only the placeholder option may remain`);
}

test('stale app options clear as soon as the Bots load starts', async () => {
  reset();
  let releaseBots;
  installApi({
    getApprovedBots: () => new Promise((resolve) => { releaseBots = resolve; }),
  });

  const pending = loadServerBots(A);
  assertStaleCleared('while the load is still in flight');

  releaseBots([]);
  await pending;
  assertStaleCleared('after the in-flight load settles empty');
});

test('a rejecting directory load clears stale app options and selection', async () => {
  reset();
  installApi({
    getBotDirectory: async () => { throw new Error('directory boom'); },
  });

  await assert.rejects(loadServerBots(A), /directory boom/);
  assertStaleCleared('after a rejecting directory load');
});

test('a rejecting approved-bots load clears stale app options and selection', async () => {
  reset();
  installApi({
    getApprovedBots: async () => { throw new Error('bots boom'); },
  });

  await assert.rejects(loadServerBots(A), /bots boom/);
  assertStaleCleared('after a rejecting approved-bots load');
});
