// Regression: loadServerBots() had its pending-requests list repainted only
// after its follow-up fetch succeeded, so reopening the reused settings modal
// resurfaced the previous server's rows (fixed in 736e8ec2). Auditing the
// remaining reused tabs after that fix: every list loader fences its response
// on a generation counter plus the captured server/account (emoji, stickers,
// invites, webhooks, bots, bans, automod, roles) -- except loadServerAuditLog,
// which painted whatever its fetch returned whenever it landed. Reopening the
// settings for another server (or switching account) while a slow audit-log
// load was in flight therefore let that late response overwrite the new
// server's list with the previous server's entries. The audit loader must
// drop superseded responses like its siblings.
//
// Scalar/text assertions only -- no happy-dom DOM deep-diff. The
// current-server/context assertions fail against the unfixed source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.showElementLoading = (el, message) => { if (el) el.textContent = message; };
window.showElementLoading = globalThis.showElementLoading;
globalThis.formatTimestamp = () => '12:00';

const A = 'srv-a';
const B = 'srv-b';
const MARKER_A = 'srv-a-audit-entry';

globalThis.AppState = window.AppState = {
  currentUser: { id: 'user-a' },
  currentServer: { id: A },
  channels: {},
  servers: [],
  roles: {},
};

globalThis.PlexiAPI = window.PlexiAPI = {};

const { loadServerAuditLog } = await import(
  '../../src/js/modules/servers/parts/server-settings-data.js'
);

function entry(marker) {
  return [{ user: { username: 'someone' }, action: 'MEMBER_BAN', target_name: marker, created_at: 1 }];
}

function reset() {
  AppState.currentUser = { id: 'user-a' };
  AppState.currentServer = { id: A };
  document.body.innerHTML = '<div id="audit-log-list">previous-list</div>';
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const listText = () => document.getElementById('audit-log-list').textContent;

test('a late audit-log response for the previous server does not paint after a switch', async () => {
  reset();
  const pendingFetch = deferred();
  PlexiAPI.getAuditLog = () => pendingFetch.promise;

  const pending = loadServerAuditLog(A);
  // Reopen/switch: the reused modal now shows server B before A's slow
  // response lands.
  AppState.currentServer = { id: B };
  pendingFetch.resolve(entry(MARKER_A));
  await pending;

  assert.equal(listText().includes(MARKER_A), false,
    'the previous server audit entries must not resurface in the reused list');
  assert.ok(listText().includes('Loading audit log...'),
    'the switched load still owns the list (loading state, not stale rows)');
});

test('a late audit-log response for the previous account does not paint after a switch', async () => {
  reset();
  const pendingFetch = deferred();
  PlexiAPI.getAuditLog = () => pendingFetch.promise;

  const pending = loadServerAuditLog(A);
  AppState.currentUser = { id: 'user-b' };
  pendingFetch.resolve(entry(MARKER_A));
  await pending;

  assert.equal(listText().includes(MARKER_A), false,
    'the previous account audit entries must not resurface in the reused list');
});

test('a current audit-log load still paints its entries', async () => {
  reset();
  PlexiAPI.getAuditLog = async () => entry(MARKER_A);

  await loadServerAuditLog(A);

  assert.ok(listText().includes(MARKER_A),
    'a load for the still-current server paints normally');
  assert.ok(listText().includes('banned member'),
    'the known action label still renders');
});
