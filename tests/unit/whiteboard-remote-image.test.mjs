// A live `image` op from a collaborator must obey the same policy as imported
// boards: only bounded raster data URLs may reach state (and later an <img>
// src sink). A peer must not be able to make viewers fetch an external tracker
// or smuggle a script-bearing URL into the board.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;

const { createImagesUi, MAX_REMOTE_IMAGES } = await import('../../src/js/whiteboard/images.js');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';

function makeUi() {
    const ctx = {
        state: { images: [], readOnly: false, canvas: null },
        replayStrokes() {},
        currentUserId: () => '1',
        renderSelection() {},
        persistSnapshot() {},
        broadcastOp() {},
        nextTemplateId: (p) => `${p}-1`,
    };
    return { ui: createImagesUi(ctx), ctx };
}

test('a bounded PNG data URL from a peer is accepted', () => {
    const { ui, ctx } = makeUi();
    ui.applyRemoteImage({
        image: { id: 'im-1', x: 10, y: 20, w: 100, h: 80, src: PNG },
    });
    assert.equal(ctx.state.images.length, 1);
    assert.equal(ctx.state.images[0].src, PNG);
    assert.equal(ctx.state.images[0].x, 10);
});

test('external tracker, script and svg URLs are rejected', () => {
    const hostile = [
        'https://attacker.example/track.png',
        'javascript:window.__pwned=1',
        'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Pjwvc2NyaXB0Pjwvc3ZnPg==',
        'vbscript:msgbox(1)',
    ];
    for (const src of hostile) {
        const { ui, ctx } = makeUi();
        ui.applyRemoteImage({ image: { id: 'im-1', src } });
        assert.equal(ctx.state.images.length, 0, `must reject ${src}`);
    }
});

test('oversized payloads are dropped and dimensions are clamped', () => {
    const { ui, ctx } = makeUi();
    ui.applyRemoteImage({
        image: { id: 'im-1', src: 'data:image/png;base64,' + 'A'.repeat(700000) },
    });
    assert.equal(ctx.state.images.length, 0, 'oversized src must be dropped');

    ui.applyRemoteImage({
        image: { id: 'im-2', src: PNG, w: -500, h: 999999 },
    });
    assert.equal(ctx.state.images.length, 1);
    assert.equal(ctx.state.images[0].w, 1);
    assert.equal(ctx.state.images[0].h, 1024);
});

test('a peer cannot replace a valid image with a hostile source', () => {
    const { ui, ctx } = makeUi();
    ui.applyRemoteImage({ image: { id: 'im-1', src: PNG } });
    ui.applyRemoteImage({ image: { id: 'im-1', src: 'https://attacker.example/x.png' } });
    assert.equal(ctx.state.images.length, 1);
    assert.equal(ctx.state.images[0].src, PNG, 'the original data URL is preserved');
});

test('a peer cannot flood a board with unbounded images (import-parity cap)', () => {
    const { ui, ctx } = makeUi();
    // Start at the same ceiling an imported .plexiboard would produce.
    ctx.state.images = Array.from({ length: MAX_REMOTE_IMAGES }, (_, i) => ({
        id: 'im-' + i, x: 0, y: 0, w: 100, h: 80, src: PNG,
    }));

    ui.applyRemoteImage({ image: { id: 'im-flood', src: PNG, x: 1, y: 1 } });
    assert.equal(ctx.state.images.length, MAX_REMOTE_IMAGES, 'new images are refused at the cap');
    assert.ok(!ctx.state.images.some((im) => im.id === 'im-flood'));

    // Updates to an existing image must still work while the board is full.
    ui.applyRemoteImage({ image: { id: 'im-0', src: PNG, x: 42, y: 7 } });
    assert.equal(ctx.state.images.length, MAX_REMOTE_IMAGES);
    assert.equal(ctx.state.images[0].x, 42, 'existing images remain editable at the cap');
});
