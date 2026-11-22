import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// The DOM is only used by the collaborator layer; provide it before importing
// the modules so their import-time browser guards behave consistently.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createThumbnailResolver, THUMBNAIL_CACHE_LIMIT } = await import(
    '../../src/js/suite/apps/plexistash/stash-home.js'
);
const { createCursorLayer, CURSOR_BADGE_LIMIT } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/collaborators.js'
);

test('thumbnail resolver cache is bounded and evicts the least-recently fetched entry', async () => {
    let ticketCalls = 0;
    let clock = 1_000_000;
    const resolve = createThumbnailResolver({
        now: () => clock,
        createTicket: async (id) => {
            ticketCalls += 1;
            return { ticket: `t-${id}`, expires_at: clock + 3_600_000 };
        },
        redeemTicket: async (ticket) => ({
            media_url: `https://cdn.example/${ticket}.png`,
            expires_at: clock + 3_600_000,
        }),
    });

    // Resolve well past the cache bound with distinct item ids.
    const extras = 5;
    for (let i = 0; i < THUMBNAIL_CACHE_LIMIT + extras; i += 1) {
        await resolve(`item-${i}`);
    }
    assert.equal(ticketCalls, THUMBNAIL_CACHE_LIMIT + extras);

    // The earliest ids were evicted: re-resolving one must redeem a fresh URL.
    await resolve('item-0');
    assert.equal(ticketCalls, THUMBNAIL_CACHE_LIMIT + extras + 1,
        'an evicted entry must be re-fetched on its next render');

    // A recently resolved id is still cached and must not burn a new ticket.
    await resolve(`item-${THUMBNAIL_CACHE_LIMIT + extras - 1}`);
    assert.equal(ticketCalls, THUMBNAIL_CACHE_LIMIT + extras + 1,
        'recent entries must survive eviction');
});

test('cursor layer caps live badges and timer handles from remote actor ids', () => {
    const host = window.document.createElement('div');
    window.document.body.appendChild(host);
    const layer = createCursorLayer(host, window.document);

    for (let i = 0; i < CURSOR_BADGE_LIMIT + 10; i += 1) {
        layer.show({ userId: `u-${i}`, name: `User ${i}`, row: i, column: 0 });
    }

    assert.equal(layer.badges.size, CURSOR_BADGE_LIMIT,
        'the badge registry must not grow without bound');
    assert.equal(layer.querySelectorAll('.plexisum-collab-cursor').length, CURSOR_BADGE_LIMIT,
        'the DOM overlay must not grow without bound');
    assert.equal(layer.badges.has('u-0'), false, 'the oldest actor must be evicted');
    assert.equal(layer.badges.has(`u-${CURSOR_BADGE_LIMIT + 9}`), true,
        'the newest actor must be retained');
    layer.clear();
});
