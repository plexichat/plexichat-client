// Usability regression: loadServerAutomod(serverId) painted whatever
// response arrived last into the single shared #automod-rules-list of the
// reused server-settings modal. A superseded request (A -> B -> A), a response
// that landed after the modal moved to another server, or one from a previous
// account could overwrite the tab that is actually on screen (and cache the
// abandoned server's rules). Only a response for the newest request, the
// server the modal shows and the active account may paint.
//
// Scalar/boolean assertions only (rendered rule names) -- no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

globalThis.showElementLoading = () => {};
win.showElementLoading = globalThis.showElementLoading;

const A = 'srv-a';
const B = 'srv-b';

globalThis.AppState = win.AppState = {
  currentUser: { id: 'user-a' },
  currentServer: { id: A },
  roles: { [A]: [], [B]: [] },
};

const { loadServerAutomod } = await import(
  '../../src/js/modules/servers/parts/server-automod.js'
);

function reset() {
  AppState.currentUser = { id: 'user-a' };
  AppState.currentServer = { id: A };
  AppState.roles = { [A]: [], [B]: [] };
  document.body.innerHTML =
    '<div id="server-settings-modal" data-server-id="srv-a"></div>'
    + '<div id="automod-rules-list"></div>';
}

function showServer(serverId) {
  document.getElementById('server-settings-modal').dataset.serverId = String(serverId);
  AppState.currentServer = { id: serverId };
}

/** One controllable promise per rules call, in call order. */
function installApi() {
  const calls = [];
  globalThis.PlexiAPI = win.PlexiAPI = {
    getServerAutomodRules: (sid) => {
      let resolve;
      const promise = new Promise((r) => { resolve = r; });
      calls.push({ sid: String(sid), resolve });
      return promise;
    },
  };
  return calls;
}

/** Scalar snapshot of the rule names currently painted in the shared list. */
function renderedNames() {
  return [...document.querySelectorAll('#automod-rules-list tr[data-rule-id] strong')]
    .map((el) => el.textContent.trim());
}

const rule = (name) => ({ id: name, name, rule_type: 'keyword', enabled: true });
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a valid automod load still renders into the shared settings list', async () => {
  reset();
  installApi();
  globalThis.PlexiAPI.getServerAutomodRules = () => Promise.resolve([rule('rule-a')]);

  await loadServerAutomod(A);
  await flush();

  assert.deepEqual(renderedNames(), ['rule-a'], 'the current server renders normally');
});

test('a superseded automod request must not win an A->B->A switch', async () => {
  reset();
  const calls = installApi();

  const first = loadServerAutomod(A);   // A, pending (oldest)
  await flush();
  showServer(B);
  const second = loadServerAutomod(B);  // B, pending (newest)
  await flush();
  assert.equal(calls.length, 2);

  calls[1].resolve([rule('rule-b')]);
  await second;
  await flush();
  assert.deepEqual(renderedNames(), ['rule-b'], 'the current server renders normally');

  showServer(A);                       // back to A -- no new request
  calls[0].resolve([rule('rule-a')]);
  await first;
  await flush();

  assert.deepEqual(
    renderedNames(),
    ['rule-b'],
    'the oldest request is stale even though its server id matches the modal again',
  );
});

test('an automod fetch landing after the modal switched servers must not paint', async () => {
  reset();
  const calls = installApi();

  const pending = loadServerAutomod(A); // A, pending
  await flush();
  assert.equal(calls.length, 1, 'rules for A were requested');
  showServer(B);                        // switch with no new request
  calls[0].resolve([rule('rule-a')]);
  await pending;
  await flush();

  assert.equal(
    renderedNames().includes('rule-a'),
    false,
    'the abandoned server rules must not paint into the shared settings list',
  );
});

test('an automod fetch landing after an account switch must not paint', async () => {
  reset();
  const calls = installApi();

  const pending = loadServerAutomod(A); // account A, pending
  await flush();
  assert.equal(calls.length, 1);
  AppState.currentUser = { id: 'user-b' }; // same-tab account switch
  calls[0].resolve([rule('rule-a')]);
  await pending;
  await flush();

  assert.equal(
    renderedNames().includes('rule-a'),
    false,
    'account A rules must not leak into account B',
  );
});
