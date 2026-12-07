/**
 * PlexiBoard operation panel: cursor-based history, keyboard undo/redo, and the
 * staged snapshot progress indicator.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    SNAPSHOT_STAGES,
    advanceSnapshotProgress,
    attachHistoryShortcuts,
    canRedoLog,
    canUndoLog,
    createOperationLog,
    createSnapshotProgress,
    describeOperation,
    jumpToOperation,
    recordOperation,
    redoOperation,
    renderHistoryPanel,
    renderSnapshotProgress,
    snapshotProgressModel,
    undoOperation,
    updateHistoryPanel,
    updateSnapshotProgress,
} = await import('../../src/js/suite/apps/plexiboard/operation-panel.js');

test('operation log tracks a cursor and supports undo, redo and jumps', () => {
    const log = createOperationLog(3);
    assert.equal(canUndoLog(log), false);
    recordOperation(log, { label: 'Sticky note', kind: 'add' });
    recordOperation(log, { label: 'Frame', kind: 'add' });
    assert.equal(canUndoLog(log), true);
    assert.equal(canRedoLog(log), false);
    assert.equal(undoOperation(log).label, 'Frame');
    assert.equal(canRedoLog(log), true);
    assert.equal(redoOperation(log).label, 'Frame');

    recordOperation(log, { label: 'Shape', kind: 'add' });
    recordOperation(log, { label: 'Text', kind: 'update' });
    recordOperation(log, { label: 'Connector', kind: 'add' });
    assert.equal(log.entries.length, 3, 'bounded log');
    assert.deepEqual(log.entries.map((e) => e.label), ['Shape', 'Text', 'Connector']);
    assert.equal(canRedoLog(log), false, 'a fresh operation clears the redo tail');
    assert.deepEqual(jumpToOperation(log, 0).label, 'Shape');
    assert.equal(jumpToOperation(log, 99), null);
    assert.equal(describeOperation({ kind: 'remove', label: 'Old sticky' }), 'Deleted Old sticky');
    assert.equal(describeOperation(null), 'No operations');
});

test('history panel marks the current state and jumps on click', () => {
    const log = createOperationLog();
    recordOperation(log, { label: 'Note A', kind: 'add' });
    recordOperation(log, { label: 'Note B', kind: 'add' });
    undoOperation(log);
    let jumped = null;
    const panel = renderHistoryPanel({ log, onSelect: (index) => { jumped = index; } });
    assert.equal(panel.querySelectorAll('.plexiboard-history-entry').length, 2);
    assert.equal(panel.querySelector('[aria-current="step"]').dataset.index, '0');
    assert.ok(panel.querySelectorAll('.plexiboard-history-entry')[1].classList.contains('is-undone'));
    panel.querySelector('[data-index="1"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(jumped, 1);
    redoOperation(log);
    updateHistoryPanel(panel, log);
    assert.equal(panel.querySelector('[aria-current="step"]').dataset.index, '1');
    assert.equal(panel.querySelector('.plexiboard-history-count').textContent, '2/2');
    assert.ok(renderHistoryPanel({ log: createOperationLog() }).querySelector('.plexiboard-history-empty'));
    assert.ok([...renderHistoryPanel({ log, disabled: true }).querySelectorAll('button')].every((b) => b.disabled));
});

test('history shortcuts only fire on unmodified ctrl/cmd combos outside text fields', () => {
    let undone = 0;
    let redone = 0;
    const detach = attachHistoryShortcuts(document, {
        onUndo: () => { undone += 1; },
        onRedo: () => { redone += 1; },
    });
    const key = (options) => new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options });
    document.body.dispatchEvent(key({ key: 'z', ctrlKey: true }));
    document.body.dispatchEvent(key({ key: 'Z', metaKey: true, shiftKey: true }));
    document.body.dispatchEvent(key({ key: 'y', ctrlKey: true }));
    document.body.dispatchEvent(key({ key: 'z' }));
    assert.equal(undone, 1);
    assert.equal(redone, 2);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(key({ key: 'z', ctrlKey: true }));
    assert.equal(undone, 1);
    input.remove();
    detach();
    document.body.dispatchEvent(key({ key: 'z', ctrlKey: true }));
    assert.equal(undone, 1);
});

test('snapshot progress advances through stages with bounded percentages', () => {
    assert.deepEqual([...SNAPSHOT_STAGES], ['capture', 'diff', 'upload', 'persist', 'confirm']);
    let progress = createSnapshotProgress();
    assert.deepEqual(snapshotProgressModel(progress).status, 'idle');
    assert.equal(renderSnapshotProgress(progress).querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), '0');
    for (let i = 0; i < SNAPSHOT_STAGES.length; i += 1) progress = advanceSnapshotProgress(progress);
    assert.equal(progress.status, 'complete');
    assert.equal(progress.stage, 5);
    assert.equal(snapshotProgressModel(progress).percent, 100);
    assert.equal(snapshotProgressModel(progress).label, 'Snapshot saved');
    assert.equal(advanceSnapshotProgress(progress).stage, 5, 'complete is terminal');
});

test('snapshot progress renders and updates in place', () => {
    const root = renderSnapshotProgress(advanceSnapshotProgress(createSnapshotProgress()));
    assert.equal(root.querySelectorAll('.plexiboard-snapshot-stage').length, 5);
    assert.equal(root.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), '20');
    assert.equal(root.querySelector('[role="progressbar"]').getAttribute('aria-valuetext'), '20%');
    let progress = createSnapshotProgress();
    for (let i = 0; i < 3; i += 1) progress = advanceSnapshotProgress(progress);
    updateSnapshotProgress(root, progress);
    assert.equal(root.dataset.status, 'syncing');
    assert.equal(root.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), '60');
    assert.equal(root.querySelector('[role="progressbar"]').getAttribute('aria-valuetext'), '60%');
    assert.equal(root.querySelector('.plexiboard-snapshot-stage.is-done').dataset.stage, 'capture');
});
