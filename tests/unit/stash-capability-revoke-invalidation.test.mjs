// Cached signed capability URLs must not outlive the authorization that minted
// them. `createThumbnailResolver()` in stash-home.js keeps a module-level,
// item-id-keyed map of RESOLVED SIGNED MEDIA URLS. A cache HIT returns the URL
// with no credential/permission check. The account-switch seam clears the map
// on identity change, but a REVOKE (item trashed / grant withdrawn) within the
// same account left the still-unexpired URL cached — so a URL minted while the
// user still had access kept being served after access was removed.
//
// Minimal browser stubs only. No happy-dom DOM deep-diff assertions (they OOM).
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); },
};
globalThis.sessionStorage = {
  getItem() { return null; }, setItem() {}, removeItem() {}, clear() {},
};
const AppState = {
  currentUser: { id: 'user-A' },
  channels: {}, members: {}, messages: {}, relationships: [],
  roles: {}, permissions: {}, lastRead: {}, unreadCounts: {},
};
globalThis.window = {
  AppState,
  addEventListener() {},
  location: { pathname: '/app', search: '', origin: 'https://app.example' },
  history: { replaceState() {} },
};
globalThis.AppState = AppState;
globalThis.document = {
  addEventListener() {},
  hidden: false,
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};

const stashHome = await import('../../src/js/suite/apps/plexistash/stash-home.js');
const { createThumbnailResolver, getStashThumbnailCacheStats } = stashHome;
const { state } = await import('../../src/js/api/state.js');
const { deleteStashItem, revokeStashGrant } = await import('../../src/js/api/stash.js');

// Post-fix the module exposes a seam to drop all cached capability URLs; use it
// to isolate tests. Pre-fix it is absent (a no-op), which is exactly the state
// the leak assertions below must catch.
function resetCapabilities() {
  if (typeof stashHome.invalidateStashCapability === 'function') {
    stashHome.invalidateStashCapability();
  }
}

const FUTURE = 9e15; // distant expiry: only an explicit revoke can invalidate
let ticketCalls = 0;
const resolveThumbnail = createThumbnailResolver({
  now: () => 1,
  createTicket: async () => {
    ticketCalls += 1;
    return { ticket: `t${ticketCalls}-${AppState.currentUser.id}`, expires_at: FUTURE };
  },
  redeemTicket: async (ticket) => ({
    media_url: `https://cdn.example/${ticket}.png`,
    expires_at: FUTURE,
  }),
});

const ITEM = 'item-shared';

function stubApi() {
  state.baseUrl = 'https://app.example/api/v1';
  state.token = 'BEARER_SECRET';
  state.accessToken = 'MIRROR_SECRET';
  globalThis.fetch = async (url, init) => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ success: true }),
  });
}

test('trashing an item drops its cached signed capability URL', async () => {
  store.clear();
  resetCapabilities();
  stubApi();

  const firstUrl = await resolveThumbnail(ITEM);
  assert.match(firstUrl, /user-A/, 'baseline: A signed URL minted and cached');
  const callsBeforeRevoke = ticketCalls;
  assert.equal(getStashThumbnailCacheStats().entries, 1, 'baseline: one cached URL');

  // The same signed-in user trashes the item. The authorization that minted
  // the cached URL is gone, so the very next resolve must go through a fresh
  // credentialed ticket/redeem — not hand back the stale cached URL.
  const deleted = await deleteStashItem(ITEM);
  assert.equal(deleted.error, undefined, 'the revoke itself succeeded');

  assert.equal(
    getStashThumbnailCacheStats().entries, 0,
    'trashing an item must invalidate its cached signed URL',
  );
  const afterUrl = await resolveThumbnail(ITEM);
  assert.equal(
    ticketCalls, callsBeforeRevoke + 1,
    'a stale signed URL must never be served after the item was revoked; a cache hit here is the leak',
  );
  assert.notEqual(afterUrl, firstUrl, 'the re-served URL must be freshly minted');
});

test('revoking a grant invalidates cached signed capability URLs', async () => {
  store.clear();
  resetCapabilities();
  stubApi();

  const firstUrl = await resolveThumbnail('grant-item');
  assert.match(firstUrl, /user-A/, 'baseline: signed URL minted and cached');
  const callsBeforeRevoke = ticketCalls;
  assert.equal(getStashThumbnailCacheStats().entries, 1, 'baseline: one cached URL');

  // Grant withdrawal without an item id must fail closed: no cached capability
  // URL may survive a permission change.
  const revoked = await revokeStashGrant('grant-42');
  assert.equal(revoked.error, undefined, 'the revoke itself succeeded');

  assert.equal(
    getStashThumbnailCacheStats().entries, 0,
    'revoking a grant must invalidate cached signed URLs',
  );
  const afterUrl = await resolveThumbnail('grant-item');
  assert.equal(
    ticketCalls, callsBeforeRevoke + 1,
    'a stale signed URL must never be served after a grant was revoked',
  );
  assert.notEqual(afterUrl, firstUrl, 'the re-served URL must be freshly minted');
});

test('reconciling the same account still reuses its cached signed URL', async () => {
  store.clear();
  resetCapabilities();
  stubApi();

  // No revoke happens here: the ordinary same-account path must keep the
  // caching perf gain. (The account-switch seam is a no-op for a same id.)
  const c1 = await resolveThumbnail('keep-item');
  const before = ticketCalls;
  const c2 = await resolveThumbnail('keep-item');
  assert.equal(ticketCalls, before, 'no revoke: same-account cache must be reused');
  assert.equal(c2, c1, 'same-account cache hit returns the same signed URL');
});
