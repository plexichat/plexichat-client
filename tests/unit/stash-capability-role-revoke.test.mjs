// Losing a role that carried `server.manage` withdraws the account's
// Stash preview/download capability for server-scoped items it does not own
// (backend StashManager._authorize: server branch checks
// `_can_administer_server`, which is role/permission derived). Both a gateway
// GUILD_ROLE_DELETE for a role we held and an explicit removeRole() targeting
// ourselves must drop the cached signed URL. Role events for roles we never
// held, and role removals aimed at other members, must preserve the cache.
//
// Minimal browser stubs only; no happy-dom DOM deep-diff assertions (they OOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true});

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';
const SERVER = '2000000000000000001';
const ROLE_ME = '3000000000000000001';
const ROLE_OTHER = '3000000000000000002';

globalThis.AppState = {
  currentUser: { id: ME },
  currentServer: null,
  servers: [{ id: SERVER, name: 'A server' }],
  channels: {}, roles: {}, permissions: {},
  members: {
    [SERVER]: [
      { user_id: ME, roles: [ROLE_ME] },
      { user_id: OTHER, roles: [ROLE_OTHER] },
    ],
  },
  relationships: [], lastRead: {}, unreadCounts: {},
};
win.AppState = globalThis.AppState;

const stashHome = await import('../../src/js/suite/apps/plexistash/stash-home.js');
const { createThumbnailResolver, getStashThumbnailCacheStats } = stashHome;
const { state } = await import('../../src/js/api/state.js');
const { removeRole } = await import('../../src/js/api/servers.js');
await import('../../src/js/live-update.js'); // publishes window.LiveUpdate
const LiveUpdate = win.LiveUpdate;

function resetCapabilities() {
  if (typeof stashHome.invalidateStashCapability === 'function') {
    stashHome.invalidateStashCapability();
  }
}

const FUTURE = 9e15;
let ticketCalls = 0;
const resolveThumbnail = createThumbnailResolver({
  now: () => 1,
  createTicket: async () => {
    ticketCalls += 1;
    return { ticket: `t${ticketCalls}`, expires_at: FUTURE };
  },
  redeemTicket: async (ticket) => ({
    media_url: `https://cdn.example/${ticket}.png`,
    expires_at: FUTURE,
  }),
});

async function mint(itemId) {
  resetCapabilities();
  const url = await resolveThumbnail(itemId);
  assert.equal(getStashThumbnailCacheStats().entries, 1, 'baseline: one cached signed URL');
  return { url, calls: ticketCalls };
}

function stubApi() {
  state.baseUrl = 'https://app.example/api/v1';
  state.token = 'BEARER_SECRET';
  state.accessToken = 'MIRROR_SECRET';
  globalThis.fetch = async () => ({
    ok: true,
    status: 204,
    headers: { get: () => null },
    json: async () => ({}),
    text: async () => '',
  });
}

test('GUILD_ROLE_DELETE for a role we held invalidates; an unrelated role does not', async () => {
  const { url: first, calls } = await mint('role-item');

  // A role we never held is deleted: our authorization is untouched.
  LiveUpdate.handleGateway('GUILD_ROLE_DELETE', { guild_id: SERVER, role_id: ROLE_OTHER });
  assert.equal(getStashThumbnailCacheStats().entries, 1, 'unrelated role deletion must not invalidate');
  assert.equal(ticketCalls, calls, 'unaffected account keeps its cached signed URL');
  assert.equal(await resolveThumbnail('role-item'), first, 'same URL still served');

  // A role we DO hold is deleted: role-derived server.manage (and thus Stash
  // preview/download on server items) is gone, so the cached capability dies.
  LiveUpdate.handleGateway('GUILD_ROLE_DELETE', { guild_id: SERVER, role_id: ROLE_ME });
  assert.equal(getStashThumbnailCacheStats().entries, 0, 'losing a held role must invalidate cached signed URLs');
  await resolveThumbnail('role-item');
  assert.equal(ticketCalls, calls + 1, 'stale capability must not be served after role loss');
});

test('removeRole targeting ourselves invalidates; targeting another member does not', async () => {
  stubApi();
  const { calls } = await mint('removed-role-item');

  const other = await removeRole(SERVER, OTHER, ROLE_OTHER);
  assert.equal(other.error, undefined, 'the role removal itself succeeded');
  assert.equal(getStashThumbnailCacheStats().entries, 1, 'removing a role from another member must not invalidate');
  assert.equal(ticketCalls, calls, 'unaffected account keeps its cached signed URL');

  const self = await removeRole(SERVER, ME, ROLE_ME);
  assert.equal(self.error, undefined, 'the role removal itself succeeded');
  assert.equal(getStashThumbnailCacheStats().entries, 0, 'removing a role from ourselves must invalidate cached signed URLs');
  await resolveThumbnail('removed-role-item');
  assert.equal(ticketCalls, calls + 1, 'stale capability must not be served after self role removal');
});
