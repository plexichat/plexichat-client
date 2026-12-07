/**
 * PlexiBoard history + sync status: bounded undo/redo stacks, explicit button
 * states, and live/offline/reconnecting progress indicators.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    canRedo,
    canUndo,
    connectionProgress,
    createHistoryState,
    pushHistory,
    redo,
    renderConnectionProgress,
    renderHistoryControls,
    undo,
    updateConnectionProgress,
} = await import('../../src/js/suite/apps/plexiboard/history.js');

test('history is a bounded undo/redo stack with redo invalidation', () => {
    const state = createHistoryState(2);
    assert.equal(canUndo(state), false);
    pushHistory(state, { id: 1 });
    pushHistory(state, { id: 2 });
    assert.equal(canUndo(state), true);
    assert.deepEqual(undo(state), { id: 2 });
    assert.equal(canRedo(state), true);
    assert.deepEqual(redo(state), { id: 2 });
    pushHistory(state, { id: 3 });
    pushHistory(state, { id: 4 });
    assert.equal(state.undo.length, 2, 'bounded to the configured limit');
    assert.equal(state.undo[0].id, 3);
    assert.equal(canRedo(state), false, 'a new operation clears the redo stack');
    assert.deepEqual(undo(state), { id: 4 });
    assert.equal(undo(createHistoryState()), null);
    assert.equal(redo(createHistoryState()), null);
});

test('renderHistoryControls disables unavailable actions and fires callbacks', () => {
    let undone = 0;
    let redone = 0;
    const state = createHistoryState();
    pushHistory(state, { id: 1 });
    const root = renderHistoryControls({
        history: state,
        onUndo: () => { undone += 1; undo(state); },
        onRedo: () => { redone += 1; redo(state); },
    });
    const undoBtn = root.querySelector('.plexiboard-undo');
    assert.equal(undoBtn.disabled, false);
    assert.equal(root.querySelector('.plexiboard-redo').disabled, true);
    undoBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(undone, 1);
    assert.equal(canRedo(state), true, 'undo populated the redo stack');

    const refreshed = renderHistoryControls({
        history: state,
        onUndo: () => {},
        onRedo: () => { redone += 1; redo(state); },
    });
    const redoBtn = refreshed.querySelector('.plexiboard-redo');
    assert.equal(redoBtn.disabled, false);
    redoBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(redone, 1);
    assert.equal(renderHistoryControls({ disabled: true, history: state }).querySelector('button').disabled, true);
});

test('connectionProgress derives labels, details and clamped percentages', () => {
    assert.deepEqual(connectionProgress('live', { pending: 3 }), {
        state: 'live', label: 'Live', detail: 'All changes synced', percent: 100,
    });
    const reconnecting = connectionProgress('reconnecting', { snapshot: 62.4, pending: 2 });
    assert.equal(reconnecting.percent, 62);
    assert.match(reconnecting.detail, /2 operations queued/);
    const offline = connectionProgress('offline', { snapshot: 500, pending: -1 });
    assert.equal(offline.percent, 100);
    assert.match(offline.detail, /Working offline/);
    assert.equal(connectionProgress('bogus').state, 'offline');
});

test('renderConnectionProgress exposes ARIA progress semantics and updates in place', () => {
    const root = renderConnectionProgress({ connection: 'reconnecting', snapshot: 40, pending: 1 });
    assert.equal(root.dataset.connection, 'reconnecting');
    assert.equal(root.getAttribute('aria-live'), 'polite');
    const bar = root.querySelector('[role="progressbar"]');
    assert.equal(bar.getAttribute('aria-valuenow'), '40');
    assert.equal(bar.getAttribute('aria-valuetext'), '40%');
    assert.equal(root.querySelector('.plexiboard-sync-fill').style.width, '40%');
    assert.match(root.querySelector('.plexiboard-sync-detail').textContent, /1 operation queued/);

    updateConnectionProgress(root, 'live', { pending: 0 });
    assert.equal(root.dataset.connection, 'live');
    assert.equal(bar.getAttribute('aria-valuenow'), '100');
    assert.equal(bar.getAttribute('aria-valuetext'), '100%');
    assert.equal(root.querySelector('.plexiboard-sync-fill').style.width, '100%');
    assert.match(root.querySelector('.plexiboard-sync-headline').textContent, /Live/);
});
