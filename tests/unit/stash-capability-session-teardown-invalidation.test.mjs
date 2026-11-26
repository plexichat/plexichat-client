// The one authorization-withdrawal path the Stash revoke fix missed: session
// teardown. Every explicit logout and every 401 "session expired" sign-out
// funnels through clearSessionState() in api/core.js. That wiped the API,
// dedup and persisted-storage caches but left the module-level, item-id-keyed
// Stash signed-URL resolver cache intact. A capability URL minted while the
// session was live was therefore handed straight back by the next
// resolveThumbnail() call after logout, with no credential/permission check.
//
// Minimal browser stubs only; no happy-dom DOM deep-diff assertions (they OOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });

const stashHome = await import('../../src/js/suite/apps/plexistash/stash-home.js');
const core = await import('../../src/js/api/core.js');
const { createThumbnailResolver, getStashThumbnailCacheStats } = stashHome;

function resetCapabilities() {
    if (typeof stashHome.invalidateStashCapability === 'function') {
        stashHome.invalidateStashCapability();
    }
}

const FUTURE = 9e15; // distant expiry: only an explicit teardown can invalidate
let ticketCalls = 0;
const resolveThumbnail = createThumbnailResolver({
    now: () => 1,
    createTicket: async () => {
        ticketCalls += 1;
        return { ticket: `t${ticketCalls}-old-session`, expires_at: FUTURE };
    },
    redeemTicket: async (ticket) => ({
        media_url: `https://cdn.example/${ticket}.png`,
        expires_at: FUTURE,
    }),
});

const ITEM = 'item-under-old-session';

test('session teardown drops the signed capability URL minted under that session', async () => {
    resetCapabilities();

    const firstUrl = await resolveThumbnail(ITEM);
    assert.match(firstUrl, /old-session/, 'baseline: signed URL minted and cached');
    const callsBeforeTeardown = ticketCalls;
    assert.equal(getStashThumbnailCacheStats().entries, 1, 'baseline: one cached URL');

    // The session is revoked. Both explicit logout and the 401 sign-out path
    // reach this single choke point, so the cached capability must die here.
    core.clearSessionState();

    assert.equal(
        getStashThumbnailCacheStats().entries, 0,
        'session teardown must invalidate cached signed capability URLs',
    );
    const afterUrl = await resolveThumbnail(ITEM);
    assert.equal(
        ticketCalls, callsBeforeTeardown + 1,
        'a capability minted before logout must not be served after it; a cache hit here is the leak',
    );
    assert.notEqual(afterUrl, firstUrl, 'the re-served URL must be freshly minted');
});

test('an ordinary in-session resolve still reuses its cached signed URL', async () => {
    resetCapabilities();

    // No teardown/revoke: the normal same-account path must keep the cache win.
    const first = await resolveThumbnail('keep-item');
    const before = ticketCalls;
    const second = await resolveThumbnail('keep-item');
    assert.equal(ticketCalls, before, 'no revoke: same-account cache must be reused');
    assert.equal(second, first, 'same-account cache hit returns the same signed URL');
});
