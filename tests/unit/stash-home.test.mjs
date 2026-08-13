import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// Provide a DOM before any DOM-rendering helper runs (the module only touches
// document inside renderStashViewToolbar, so the hoisted import is safe).
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    STASH_VIEW_MODES,
    createThumbnailResolver,
    isStashImage,
    renderStashViewToolbar,
} = await import('../../src/js/suite/apps/plexistash/stash-home.js');

test('isStashImage detects image file and shortcut items only', () => {
    assert.equal(isStashImage({ item_type: 'file', metadata: { content_type: 'image/png' } }), true);
    assert.equal(isStashImage({ item_type: 'shortcut', metadata: { content_type: 'image/jpeg' } }), true);
    assert.equal(isStashImage({ item_type: 'file', metadata: { content_type: 'application/pdf' } }), false);
    assert.equal(isStashImage({ item_type: 'note', metadata: { content_type: 'image/png' } }), false);
    assert.equal(isStashImage({ item_type: 'file' }), false);
    assert.equal(isStashImage({ item_type: 'file', metadata: 'not-an-object' }), false);
    assert.equal(isStashImage(null), false);
});

test('createThumbnailResolver resolves, caches, and re-fetches on expiry', async () => {
    let ticketCalls = 0;
    let redeemCalls = 0;
    let clock = 1_000_000;
    const resolve = createThumbnailResolver({
        now: () => clock,
        createTicket: async (id) => {
            ticketCalls += 1;
            return { ticket: `ticket-${id}`, expires_at: clock + 3_600_000 };
        },
        redeemTicket: async (ticket) => {
            redeemCalls += 1;
            return { media_url: `https://cdn.example/${ticket}.png`, expires_at: clock + 3_600_000 };
        },
    });

    const first = await resolve(42);
    assert.equal(first, 'https://cdn.example/ticket-42.png');

    // Cached: the second resolve must not hit the ticket/redeem endpoints.
    assert.equal(await resolve(42), first);
    assert.equal(ticketCalls, 1);
    assert.equal(redeemCalls, 1);

    // Past expiry, the next resolve re-fetches a fresh signed URL.
    clock += 3_600_001;
    assert.equal(await resolve(42), 'https://cdn.example/ticket-42.png');
    assert.equal(ticketCalls, 2);
    assert.equal(redeemCalls, 2);
});

test('createThumbnailResolver returns null on ticket error, redeem error, or missing url', async () => {
    const denied = createThumbnailResolver({
        createTicket: async () => ({ error: { message: 'denied' } }),
        redeemTicket: async () => ({ media_url: 'x' }),
    });
    assert.equal(await denied(1), null);

    const redeemFailed = createThumbnailResolver({
        createTicket: async () => ({ ticket: 't' }),
        redeemTicket: async () => ({ error: { message: 'denied' } }),
    });
    assert.equal(await redeemFailed(1), null);

    const noUrl = createThumbnailResolver({
        createTicket: async () => ({ ticket: 't' }),
        redeemTicket: async () => ({ media_url: null }),
    });
    assert.equal(await noUrl(1), null);

    const noTicket = createThumbnailResolver({
        createTicket: async () => ({ ok: true }),
        redeemTicket: async () => ({ media_url: 'x' }),
    });
    assert.equal(await noTicket(1), null);
});

test('renderStashViewToolbar renders grid/list buttons with the active mode pressed', () => {
    const toolbar = renderStashViewToolbar({ viewMode: 'grid' });
    const buttons = toolbar.querySelectorAll('button.plexisuite-view-toggle-btn');
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].textContent.trim(), 'Grid');
    assert.equal(buttons[1].textContent.trim(), 'List');
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
    assert.equal(buttons[1].getAttribute('aria-pressed'), 'false');
    assert.ok(buttons[0].classList.contains('is-active'));
    assert.deepEqual(STASH_VIEW_MODES, ['grid', 'list']);
});

test('renderStashViewToolbar fires onChange for the inactive mode only', () => {
    const changes = [];
    const toolbar = renderStashViewToolbar({ viewMode: 'grid', onChange: (m) => changes.push(m) });
    const buttons = toolbar.querySelectorAll('button.plexisuite-view-toggle-btn');

    // Clicking the already-active mode is a no-op.
    buttons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.deepEqual(changes, []);

    // Clicking the inactive mode reports the new mode.
    buttons[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.deepEqual(changes, ['list']);
});
