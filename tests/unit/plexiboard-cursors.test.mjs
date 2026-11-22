/**
 * PlexiBoard cursors: deterministic colors, normalization/de-duping, stale
 * pruning, world->screen projection, selection highlights and connection
 * quality derivation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    connectionQuality,
    cursorColorFor,
    normalizeCursors,
    normalizeCursor,
    pruneStaleCursors,
    renderConnectionQuality,
    renderNamedCursor,
    renderRemoteCursors,
    updateConnectionQuality,
    updateCursorPositions,
} = await import('../../src/js/suite/apps/plexiboard/cursors.js');
const { createViewport } = await import('../../src/js/suite/apps/plexiboard/canvas.js');

const RAW = [
    { user_id: 7, display_name: 'Ada', x: 10, y: 20, lastSeen: 1000, selection: { x: 0, y: 0, width: 40, height: 30 } },
    { id: 7, name: 'Ada (new)', x: 12, y: 22, lastSeen: 2000 },
    { id: 8, username: '<img src=x onerror=alert(1)>', x: -5, y: 0, lastSeen: 1500 },
    { id: 9, name: 'Old', x: 1, y: 1, lastSeen: 10 },
    { name: 'no id', x: 1, y: 1 },
];

test('cursor colors are deterministic and bounded', () => {
    assert.equal(cursorColorFor('u-1'), cursorColorFor('u-1'));
    assert.match(cursorColorFor('anything'), /^#[0-9a-f]{6}$/i);
});

test('normalizeCursor maps fields and never emits markup', () => {
    assert.equal(normalizeCursor(null), null);
    assert.equal(normalizeCursor({ name: 'x' }), null);
    const one = normalizeCursor(RAW[0]);
    assert.equal(one.id, '7');
    assert.equal(one.name, 'Ada');
    assert.deepEqual(one.selection, { x: 0, y: 0, width: 40, height: 30 });
    const unsafe = normalizeCursor(RAW[2]);
    assert.match(unsafe.name, /<img/, 'name stays literal text data');
});

test('normalizeCursors de-dupes by id, bounds the list and prunes stale pointers', () => {
    const list = normalizeCursors(RAW, 10);
    assert.equal(list.length, 3, 'ids 7, 8 and 9 survive; invalid row is dropped');
    assert.equal(list.find((c) => c.id === '7').name, 'Ada (new)', 'newest update wins');
    assert.equal(normalizeCursors(RAW, 1).length, 1);
    const fresh = pruneStaleCursors(list, 2000, 500);
    assert.deepEqual(fresh.map((c) => c.id), ['7', '8'], 'stale id 9 removed');
});

test('named cursors and selections project through the viewport', () => {
    const viewport = createViewport({ x: 100, y: 50, zoom: 2 });
    const node = renderNamedCursor(normalizeCursor(RAW[0]), viewport);
    assert.equal(node.dataset.cursorId, '7');
    assert.equal(node.style.left, '120px');
    assert.equal(node.style.top, '90px');
    assert.equal(node.querySelector('.plexiboard-cursor-name').textContent, 'Ada');
    const highlight = node.querySelector('.plexiboard-selection-highlight');
    assert.equal(highlight.style.width, '80px');
    assert.equal(highlight.style.height, '60px');

    const layer = renderRemoteCursors({ cursors: RAW, viewport, quality: { level: 'good', label: 'Good connection', score: 92 } });
    assert.equal(layer.querySelectorAll('.plexiboard-named-cursor').length, 3);
    assert.equal(layer.querySelector('.plexiboard-quality').dataset.quality, 'good');
    updateCursorPositions(layer, { cursors: [RAW[0]], viewport: createViewport({ x: 0, y: 0, zoom: 1 }) });
    assert.equal(layer.querySelector('[data-cursor-id="7"]').style.left, '10px');
});

test('connection quality degrades with latency, loss and reconnecting state', () => {
    assert.deepEqual(connectionQuality({ connection: 'offline' }), { level: 'offline', label: 'Offline', score: 0 });
    assert.equal(connectionQuality({ connection: 'live', latencyMs: 30, loss: 0, jitterMs: 4 }).level, 'good');
    assert.equal(connectionQuality({ connection: 'live', latencyMs: 160, loss: 0.01 }).level, 'fair');
    assert.equal(connectionQuality({ connection: 'live', latencyMs: 300 }).level, 'poor');
    assert.equal(connectionQuality({ connection: 'reconnecting' }).level, 'poor');
    assert.equal(connectionQuality({ connection: 'live', loss: 0.1 }).level, 'poor');
});

test('quality badge announces level and updates in place', () => {
    const badge = renderConnectionQuality(connectionQuality({ connection: 'live', latencyMs: 40 }));
    assert.equal(badge.dataset.quality, 'good');
    assert.equal(badge.getAttribute('aria-live'), 'polite');
    assert.match(badge.textContent, /Good connection/);
    updateConnectionQuality(badge, { level: 'poor', label: 'Poor connection', score: 12 });
    assert.equal(badge.dataset.quality, 'poor');
    assert.match(badge.textContent, /Poor connection/);
    assert.match(badge.getAttribute('aria-label'), /12%/);
});
