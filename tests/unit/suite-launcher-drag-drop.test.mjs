import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    detectConflict,
    buildMovePlan,
    applyMovePlan,
    createMoveHistory,
    describeConflict,
    renderConflictDialog,
    attachCollectionDropTargets,
} = await import('../../src/js/suite/launcher/drag-drop.js');

test('detectConflict guards cycles into a descendant', () => {
    const items = [
        { id: 'root', name: 'Root' },
        { id: 'child', name: 'Child', parent_id: 'root' },
        { id: 'grand', name: 'Grand', parentId: 'child' },
    ];
    const conflict = detectConflict(items, {
        draggedId: 'root', targetCollectionId: 'grand', relation: 'into',
    });
    assert.equal(conflict?.kind, 'cycle');
    assert.equal(detectConflict(items, {
        draggedId: 'child', targetCollectionId: 'root', relation: 'into',
    }), null);
    assert.equal(detectConflict(items, { draggedId: 'root', targetCollectionId: 'root' }), null);
});

test('detectConflict finds same-name siblings at the destination', () => {
    const items = [
        { id: 'a', name: 'Notes', collection_id: 'col-1' },
        { id: 'b', name: 'notes', collectionId: 'col-1' },
        { id: 'c', name: 'Notes', collection_id: 'col-2' },
    ];
    const conflict = detectConflict(items, {
        draggedId: 'c', targetCollectionId: 'col-1', targetName: 'NOTES', relation: 'into',
    });
    assert.equal(conflict?.kind, 'name');
    assert.match(conflict.message, /NOTES/);
    assert.equal(detectConflict(items, {
        draggedId: 'c', targetCollectionId: 'col-3', targetName: 'Fresh', relation: 'into',
    }), null);
});

test('move plan applies forward and inverse restores placement', () => {
    const items = [
        { id: '1', collection_id: 'a', name: 'One' },
        { id: '2', collection_id: 'b', name: 'Two' },
        { id: '3', collection_id: 'a', name: 'Three' },
    ];
    const plan = buildMovePlan([
        { id: '1', from: 'a', to: 'b' },
        { id: '2', from: 'b', to: 'a', index: 0 },
    ]);
    assert.equal(plan.moves.length, 2);
    assert.deepEqual(plan.inverse.map((m) => m.id), ['2', '1']);
    const moved = applyMovePlan(items, plan);
    assert.deepEqual(moved.map((i) => i.collection_id), ['b', 'a', 'a']);
    const restored = applyMovePlan(moved, { moves: plan.inverse });
    assert.deepEqual(restored.map((i) => i.collection_id), ['a', 'b', 'a']);
});

test('move history is bounded and undoes the last move', () => {
    const history = createMoveHistory(2);
    assert.equal(history.canUndo, false);
    history.push(buildMovePlan([{ id: '1', from: 'a', to: 'b' }]));
    history.push(buildMovePlan([{ id: '2', from: 'a', to: 'b' }]));
    history.push(buildMovePlan([{ id: '3', from: 'a', to: 'b' }]));
    assert.equal(history.size, 2, 'bounded to the most recent moves');
    assert.equal(history.peek().moves[0].id, '3');
    assert.equal(history.undoLast().moves[0].id, '3');
    assert.equal(history.undoLast().moves[0].id, '2');
    assert.equal(history.undoLast(), null);
    assert.equal(history.canUndo, false);
});

test('describeConflict and renderConflictDialog expose an accessible alertdialog', () => {
    const window = new Window();
    globalThis.document = window.document;
    assert.match(describeConflict({ kind: 'cycle', message: 'no.' }), /not possible/);
    assert.equal(describeConflict(null), '');
    const seen = [];
    const dialog = renderConflictDialog({
        conflict: { kind: 'name', message: 'Duplicate name.' },
        onCancel: () => seen.push('cancel'),
        onReplace: () => seen.push('replace'),
    });
    assert.equal(dialog.getAttribute('role'), 'alertdialog');
    assert.equal(dialog.getAttribute('aria-modal'), 'true');
    const labelId = dialog.getAttribute('aria-labelledby');
    assert.equal(labelId, 'plexisuite-conflict-title');
    const title = dialog.querySelector('#' + labelId);
    assert.ok(title, 'aria-labelledby target is rendered');
    assert.equal(title.tagName.toLowerCase(), 'h4');
    assert.match(title.textContent, /Move conflict/);
    assert.match(dialog.querySelector('p').textContent, /Duplicate/);
    const buttons = [...dialog.querySelectorAll('button')];
    assert.deepEqual(buttons.map((b) => b.textContent), ['Cancel', 'Replace']);
    buttons[0].click();
    buttons[1].click();
    assert.deepEqual(seen, ['cancel', 'replace']);
});

test('attachCollectionDropTargets highlights and reports drops, then cleans up', () => {
    const window = new Window();
    globalThis.document = window.document;
    const host = window.document.createElement('div');
    const target = window.document.createElement('div');
    target.dataset.collectionId = 'col-9';
    host.appendChild(target);
    const seen = [];
    const cleanup = attachCollectionDropTargets(host, {
        targetSelector: '[data-collection-id]',
        onDrop: (from, to) => seen.push([from, to]),
    });
    const dt = { getData: () => 'item-4', dropEffect: 'none' };
    target.dispatchEvent(new window.Event('dragover', { bubbles: true, cancelable: true }));
    assert.equal(target.classList.contains('is-drop-target'), true);
    const drop = new window.Event('drop', { bubbles: true, cancelable: true });
    drop.dataTransfer = dt;
    target.dispatchEvent(drop);
    assert.equal(target.classList.contains('is-drop-target'), false);
    assert.deepEqual(seen, [['item-4', 'col-9']]);
    cleanup();
    target.dispatchEvent(drop);
    assert.equal(seen.length, 1);
});
