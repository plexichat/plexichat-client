// An in-tab account switch keeps this tab's modules loaded. The Stash home
// thumbnail resolver (`createThumbnailResolver` in stash-home.js) keeps a
// module-level, item-id-keyed in-memory map of RESOLVED SIGNED MEDIA URLS (the
// singleton `resolveStashThumbnail` in launcher/home-view.js is created once at
// module load). Signed URLs are short-lived capability tokens minted with the
// signed-in account's credentials; the ticket/redeem calls that produce them
// are credentialed, but a cache HIT returns the URL with no credential check.
// So without an owner seam, switching accounts in the same tab hands user B a
// still-valid URL that was minted for user A, for a shared item id.
//
// Minimal browser stubs only. No happy-dom DOM deep-diff assertions (they OOM).
import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
  getItem(k) { return storage.has(k) ? storage.get(k) : null; },
  setItem(k, v) { storage.set(k, String(v)); },
  removeItem(k) { storage.delete(k); },
  clear() { storage.clear(); },
};
const AppState = {
  currentUser: null,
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
// Minimal element stub: importing stash-home.js pulls in upload.js, whose
// module-load dropzone activation creates a live-region announcer element.
const stubElement = () => ({
  className: '', textContent: '', style: {},
  setAttribute() {}, appendChild() {}, remove() {},
});
globalThis.document = {
  addEventListener() {},
  hidden: false,
  body: { appendChild() {} },
  createElement: stubElement,
  createTextNode: (text) => ({ textContent: text }),
  contains() { return false; },
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};

const { createThumbnailResolver, getStashThumbnailCacheStats } = await import('../../src/js/suite/apps/plexistash/stash-home.js');
const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');

// A distant expiry so the only thing that can invalidate a cached URL is an
// account switch (not TTL expiry). The ticket embeds the CURRENT user id so a
// test can tell whose credential minted a returned URL.
const FUTURE = 9e15;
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

const SHARED_ITEM = 'item-shared';

function switchTo(userId) {
  AppState.currentUser = { id: userId };
  reconcileUserScopedCache(userId);
}

test('an account switch drops the previous account signed thumbnail URL', async () => {
  storage.clear();
  switchTo('user-A');

  const aUrl = await resolveThumbnail(SHARED_ITEM);
  assert.equal(aUrl, `https://cdn.example/t1-user-A.png`, 'baseline: A signed URL minted');
  const callsAfterA = ticketCalls;

  // Identity changes but the tab's modules (and the resolver's cache) stay
  // loaded. A's signed URL is still unexpired, so the ONLY thing that can stop
  // it being handed to B is an owner seam clearing the cache on the switch.
  switchTo('user-B');

  // The switch seam cleared the in-memory signed-URL cache; a cache hit is
  // impossible now, so B is forced through a fresh credentialed ticket/redeem.
  assert.equal(
    getStashThumbnailCacheStats().entries, 0,
    'account switch must clear every cached signed URL',
  );
  const bUrl = await resolveThumbnail(SHARED_ITEM);
  assert.equal(
    ticketCalls, callsAfterA + 1,
    'switch must force B to mint a fresh signed URL; a cache hit means B reused A credentialed URL',
  );
  assert.equal(
    bUrl, `https://cdn.example/t${callsAfterA + 1}-user-B.png`,
    'B must never receive A signed media URL from the in-memory cache',
  );
  assert.notEqual(bUrl, aUrl, 'B URL must be distinct from A URL after the switch');
});

test('reconciling the same account preserves its cached signed URL', async () => {
  storage.clear();
  switchTo('user-C');
  const c1 = await resolveThumbnail(SHARED_ITEM);
  const before = ticketCalls;

  // Same identity: no owner change, so the unexpired signed URL is reused.
  switchTo('user-C');
  const c2 = await resolveThumbnail(SHARED_ITEM);

  assert.equal(ticketCalls, before, 'same-account reconcile must NOT mint a new ticket');
  assert.equal(c2, c1, 'same-account reconcile must reuse the cached signed URL');
});

test('a second switch clears the second account cached signed URL too', async () => {
  storage.clear();
  switchTo('user-D');
  const d1 = await resolveThumbnail(SHARED_ITEM);
  assert.match(d1, /user-D/, 'baseline: D signed URL minted');
  const before = ticketCalls;

  switchTo('user-E');

  const eUrl = await resolveThumbnail(SHARED_ITEM);
  assert.equal(ticketCalls, before + 1, 'second switch must also force a fresh ticket');
  assert.match(eUrl, /user-E/, 'E must not inherit D signed media URL');
});
