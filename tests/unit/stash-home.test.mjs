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
    createStashCardPreview,
    createThumbnailResolver,
    getStashViewMode,
    isStashImage,
    renderStashViewToolbar,
    setStashViewMode,
    stashPreviewKind,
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

test('stashPreviewKind classifies image/video/audio/pdf and rejects everything else', () => {
    const file = (contentType) => ({ item_type: 'file', metadata: { content_type: contentType } });
    assert.equal(stashPreviewKind(file('image/png')), 'image');
    assert.equal(stashPreviewKind(file('video/mp4')), 'video');
    assert.equal(stashPreviewKind(file('audio/mpeg')), 'audio');
    assert.equal(stashPreviewKind(file('application/pdf')), 'pdf');
    assert.equal(stashPreviewKind(file('application/json')), null);
    assert.equal(stashPreviewKind({ item_type: 'note', metadata: { content_type: 'image/png' } }), null);
    assert.equal(stashPreviewKind({ item_type: 'file', metadata: 'not-an-object' }), null);
    assert.equal(stashPreviewKind(null), null);
    // Shortcuts are previewable too.
    assert.equal(stashPreviewKind({ item_type: 'shortcut', metadata: { content_type: 'video/webm' } }), 'video');
});

test('createStashCardPreview renders the right media element and resolves its URL', async () => {
    const card = document.createElement('div');
    document.body.appendChild(card);
    const resolve = async (id) => (id === 7 ? 'https://cdn.example/7.mp4' : null);

    const thumb = createStashCardPreview({ item_type: 'file', id: 7, metadata: { content_type: 'video/mp4' } }, resolve);
    assert.ok(thumb, 'video items get a preview container');
    assert.equal(thumb.dataset.previewKind, 'video');
    const video = thumb.querySelector('video');
    assert.ok(video, 'video element rendered');
    card.appendChild(thumb);
    // Resolve asynchronously, then assert the signed URL was attached.
    await new Promise((r) => { setTimeout(r, 0); });
    assert.equal(video.src, 'https://cdn.example/7.mp4');
    assert.ok(thumb.classList.contains('is-loaded'));
    card.remove();

    // Unresolvable previews keep the container but never mark it loaded.
    const thumb2 = createStashCardPreview({ item_type: 'file', id: 99, metadata: { content_type: 'image/png' } }, resolve);
    card.appendChild(thumb2);
    await new Promise((r) => { setTimeout(r, 0); });
    assert.ok(!thumb2.classList.contains('is-loaded'));
    card.remove();

    // Non-previewable items return null.
    assert.equal(createStashCardPreview({ item_type: 'note', title: 'x' }, resolve), null);
});

test('createStashCardPreview renders audio controls and pdf embeds', () => {
    const audio = createStashCardPreview({ item_type: 'file', metadata: { content_type: 'audio/mpeg' } });
    assert.ok(audio.querySelector('audio[controls]'), 'audio cards render a control');
    const pdf = createStashCardPreview({ item_type: 'file', title: 'Doc', metadata: { content_type: 'application/pdf' } });
    const embed = pdf.querySelector('embed');
    assert.ok(embed, 'pdf cards render an embed');
    assert.equal(embed.type, 'application/pdf');
});

test('getStashViewMode reads and validates the persisted mode', () => {
    const storage = new Map();
    const fakeStorage = {
        getItem: (key) => (storage.has(key) ? storage.get(key) : null),
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
    };

    assert.equal(getStashViewMode(fakeStorage), 'grid', 'unset defaults to grid');
    fakeStorage.setItem('plexisuite.stash.viewMode', 'list');
    assert.equal(getStashViewMode(fakeStorage), 'list');
    // Corrupt / unexpected values are bounded back to grid.
    fakeStorage.setItem('plexisuite.stash.viewMode', 'chart');
    assert.equal(getStashViewMode(fakeStorage), 'grid');

    setStashViewMode('list', fakeStorage);
    assert.equal(fakeStorage.getItem('plexisuite.stash.viewMode'), 'list');
    setStashViewMode('grid', fakeStorage);
    assert.equal(fakeStorage.getItem('plexisuite.stash.viewMode'), null, 'grid removes the key');
});

test('stashFileIconName classifies non-media content types', async () => {
    const { stashFileIconName, stashFileExtension } = await import('../../src/js/suite/apps/plexistash/stash-home.js');
    assert.equal(stashFileIconName({ item_type: 'file', metadata: { content_type: 'text/plain' } }), 'file-text');
    assert.equal(stashFileIconName({ item_type: 'file', metadata: { content_type: 'application/json' } }), 'file-code');
    assert.equal(stashFileIconName({ item_type: 'file', metadata: { content_type: 'application/zip' } }), 'file-archive');
    assert.equal(stashFileIconName({ item_type: 'file', title: 'data.csv', metadata: {} }), 'file-ts');
    assert.equal(stashFileExtension({ item_type: 'file', title: 'report.docx', metadata: {} }), 'DOCX');
});

test('createStashFileTypePreview builds a safe non-media thumbnail', async () => {
    const { createStashFileTypePreview } = await import('../../src/js/suite/apps/plexistash/stash-home.js');
    const el = createStashFileTypePreview({ item_type: 'file', title: 'notes.md', metadata: { content_type: 'text/markdown' } });
    assert.ok(el, 'returns an element for non-media files');
    assert.equal(el.querySelector('i').className, 'ph ph-file-text');
    assert.equal(el.querySelector('.plexisuite-card-thumb-badge').textContent, 'MD');
    assert.equal(createStashFileTypePreview({ item_type: 'file', metadata: { content_type: 'image/png' } }), null, 'media types are skipped');
});
