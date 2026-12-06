/**
 * Regression coverage for residual PlexiBoard hardening:
 *  - cursor colors stay validated even when a render helper is called with raw,
 *    untrusted presence data (CSS custom-property injection guard);
 *  - the per-frame cursor update path is bounded/de-duplicated and tolerates a
 *    malformed presence feed;
 *  - the operation log enforces its bound even when `limit`/`cursor` are
 *    poisoned (e.g. a log restored from storage or received from a peer).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    normalizeCursor,
    renderNamedCursor,
    updateCursorPositions,
} = await import('../../src/js/suite/apps/plexiboard/cursors.js');
const { createViewport } = await import('../../src/js/suite/apps/plexiboard/canvas.js');
const {
    createOperationLog,
    recordOperation,
} = await import('../../src/js/suite/apps/plexiboard/operation-panel.js');

const viewport = createViewport();

test('renderNamedCursor validates raw color before writing the CSS custom property', () => {
    const raw = {
        id: 'evil',
        name: 'Mallory',
        color: 'red; position:fixed; background:url(javascript:alert(1))',
        x: 0,
        y: 0,
    };
    const node = renderNamedCursor(raw, viewport);
    const css = node.getAttribute('style') || '';
    assert.doesNotMatch(css, /position\s*:|url\(|javascript:/, 'injected declarations never reach the style attribute');
    const color = node.style.getPropertyValue('--cursor-color');
    assert.match(color, /^#[0-9a-f]{3,8}$/i, 'color falls back to a validated hex value');
});

test('updateCursorPositions tolerates malformed feeds and applies the newest deduped update', () => {
    const node = renderNamedCursor(normalizeCursor({ id: '1', name: 'A', x: 0, y: 0 }), viewport);
    const root = document.createElement('div');
    root.appendChild(node);

    // A non-array presence feed used to throw in the raw `for...of` loop.
    updateCursorPositions(root, { cursors: null, viewport });
    updateCursorPositions(root, { cursors: 'not-a-list', viewport });

    // Two updates for the same id in reverse chronological order: the newest
    // event must win, which only holds when the list is normalized/deduped.
    updateCursorPositions(root, {
        cursors: [
            { id: '1', x: 200, y: 0, lastSeen: 2000 },
            { id: '1', x: 100, y: 0, lastSeen: 1000 },
        ],
        viewport,
    });
    assert.equal(node.style.left, '200px');
});

test('recordOperation enforces the history bound even with a poisoned limit', () => {
    const huge = createOperationLog();
    huge.limit = 1e9;
    for (let i = 0; i < 1500; i += 1) recordOperation(huge, { label: `op-${i}` });
    assert.equal(huge.entries.length, 1000, 'a huge finite limit is clamped to the hard cap');

    const infinite = createOperationLog();
    infinite.limit = Infinity;
    for (let i = 0; i < 250; i += 1) recordOperation(infinite, { label: `op-${i}` });
    assert.equal(infinite.entries.length, 100, 'a non-finite limit falls back to the default');

    const missing = createOperationLog();
    missing.limit = undefined;
    for (let i = 0; i < 250; i += 1) recordOperation(missing, { label: `op-${i}` });
    assert.equal(missing.entries.length, 100, 'a missing limit falls back to the default');
});

test('recordOperation clamps a poisoned cursor and bounds stored ids', () => {
    const log = createOperationLog();
    log.cursor = 1e9;
    recordOperation(log, { label: 'after poison', id: 'x'.repeat(5000) });
    assert.equal(log.entries.length, 1, 'a huge cursor cannot allocate a sparse array');
    assert.equal(log.cursor, 0);
    assert.equal(log.entries[0].id.length, 120, 'stored ids are length-bounded');
});
