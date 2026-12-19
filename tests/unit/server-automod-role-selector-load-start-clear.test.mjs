// Regression: loadServerAutomod put the rules list into its loading
// state and reset the editor up front, but rebuilt
// #automod-applied-roles-list only after the roles fetch resolved
// (and only reached that populate at all when the roles were not
// already cached). While that fetch was in flight -- and forever
// after, if it rejected the way a transport failure does (request()
// throws instead of resolving to {error}) -- the previous server's
// role checkboxes stayed in the reused settings tab. The editor's
// Create button unhides the editor regardless of load state, so
// those stale roles could be checked and submitted against the new
// server. The role selector must drop its stale checkboxes as soon
// as the load starts, like the bot-request app select and the
// webhook channel select already do.
//
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

globalThis.showElementLoading = (el, message) => { if (el) el.textContent = message; };
win.showElementLoading = globalThis.showElementLoading;

const A = 'srv-a';
const STALE_ROLE_ID = 'stale-role-id';

globalThis.AppState = win.AppState = {
  currentUser: { id: 'user-a' },
  currentServer: { id: A },
  roles: {},
};

const { loadServerAutomod } = await import(
  '../../src/js/modules/servers/parts/server-automod.js'
);

function reset() {
  AppState.currentUser = { id: 'user-a' };
  AppState.currentServer = { id: A };
  AppState.roles = {}; // uncached, so the load awaits the roles fetch
  document.body.innerHTML =
    '<div id="server-settings-modal" data-server-id="srv-a"></div>'
    + '<div id="automod-rules-list"></div>'
    + '<div id="automod-applied-roles-list">'
    + `<label class="checkbox-label"><input type="checkbox" class="automod-role-check" value="${STALE_ROLE_ID}" checked><span>Stale Role</span></label>`
    + '</div>';
}

function installApi(overrides) {
  globalThis.PlexiAPI = win.PlexiAPI = {
    getRoles: async () => [],
    getServerAutomodRules: async () => [],
    ...overrides,
  };
}

function assertStaleCleared(context) {
  const checks = document.querySelectorAll('.automod-role-check');
  assert.equal(checks.length, 0, `${context}: no role checkboxes may remain`);
  assert.equal(
    [...checks].some((cb) => cb.value === STALE_ROLE_ID),
    false,
    `${context}: the previous server's role must not survive`,
  );
}

test('stale automod role options clear as soon as the load starts', async () => {
  reset();
  let releaseRoles;
  installApi({
    getRoles: () => new Promise((resolve) => { releaseRoles = resolve; }),
  });

  const pending = loadServerAutomod(A);
  assertStaleCleared('while the roles load is still in flight');

  releaseRoles([]);
  await pending;
  assertStaleCleared('after the in-flight load settles empty');
});

test('a rejecting roles load clears stale automod role options', async () => {
  reset();
  installApi({
    getRoles: async () => { throw new Error('roles boom'); },
  });

  await assert.rejects(loadServerAutomod(A), /roles boom/);
  assertStaleCleared('after a rejecting roles load');
});
