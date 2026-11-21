// A self-kick / server deletion withdraws the account's server membership.
// Stash gates every server-scoped preview/download on that membership
// (backend StashManager._authorize: `_is_member(...)`), so a signed media URL
// minted before the kick must not be served from the in-memory cache after it.
// Removing a DIFFERENT member does not change our authorization and must leave
// the same-account cache intact.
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
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });

const ME = '1000000000000000001';
const OTHER = '1000000000000000002';
const SERVER = '2000000000000000001';

globalThis.AppState = {
  currentUser: { id: ME },
  currentServer: null, // keep the handler off the render path
  servers: [{ id: SERVER, name: 'A server' }],
  channels: {}, members: {}, roles: {}, permissions: {},
  relationships: [], lastRead: {}, unreadCounts: {},
};
AppState.members[SERVER] = [{ user_id: ME }, { user_id: OTHER }];

const stashHome = await import('../../src/js/suite/apps/plexistash/stash-home.js');
const { createThumbnailResolver, getStashThumbnailCacheStats } = stashHome;
const { handleServerDelete } = await import('../../src/js/modules/servers/parts/server-roles.js');

// The member handler is published on window by members.js (classic-script bridge).
win.showToast = () => {};
win.renderAvatar = () => {};
win.renderServerList = () => {};
win.selectServer = () => {};
await import('../../src/js/members.js');
const handleMemberRemove = win.handleMemberRemove;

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

test('self-kick invalidates cached signed capabilities; another member removal does not', async () => {
  const { url: first, calls } = await mint('kick-item');

  // Another member losing access is none of our business: our authorization
  // is unchanged, so the same-account cache must survive.
  handleMemberRemove({ guild_id: SERVER, user_id: OTHER });
  assert.equal(getStashThumbnailCacheStats().entries, 1, 'other-member removal must not invalidate');
  assert.equal(ticketCalls, calls, 'unaffected account keeps its cached signed URL');
  assert.equal(await resolveThumbnail('kick-item'), first, 'same URL still served');

  // The account itself is kicked: server membership is gone, so the cached
  // capability minted under it must die and the next resolve must re-mint.
  handleMemberRemove({ guild_id: SERVER, user_id: ME });
  assert.equal(getStashThumbnailCacheStats().entries, 0, 'self-kick must invalidate cached signed URLs');
  await resolveThumbnail('kick-item');
  assert.equal(ticketCalls, calls + 1, 'stale capability must not be served after self-kick');
});

test('GUILD_DELETE (kick / server deletion) invalidates cached signed capabilities', async () => {
  const { calls } = await mint('deleted-server-item');

  handleServerDelete({ id: SERVER });

  assert.equal(getStashThumbnailCacheStats().entries, 0, 'server deletion must invalidate cached signed URLs');
  await resolveThumbnail('deleted-server-item');
  assert.equal(ticketCalls, calls + 1, 'a capability minted before server loss must not be served after');
});
