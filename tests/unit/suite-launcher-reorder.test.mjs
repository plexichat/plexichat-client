import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    applyStoredOrder,
    attachDragReorder,
    readStoredOrder,
    reorderIds,
    reorderItems,
    writeStoredOrder,
} = await import('../../src/js/suite/launcher/reorder.js');

test('reorderIds moves an item and rejects unknown ids', () => {
    assert.deepEqual(reorderIds(['a', 'b', 'c', 'd'], 'a', 'c'), ['b', 'a', 'c', 'd']);
    assert.deepEqual(reorderIds(['a', 'b', 'c', 'd'], 'd', 'a', { after: true }), ['a', 'd', 'b', 'c']);
    assert.equal(reorderIds(['a', 'b'], 'x', 'a'), null);
    assert.equal(reorderIds(['a', 'b'], 'a', 'a'), null);
});

test('reorderItems preserves object identity', () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const moving = items[0];
    const next = reorderItems(items, 1, 3);
    assert.deepEqual(next.map((i) => i.id), [2, 1, 3]);
    assert.equal(next[1], moving);
});

test('attachDragReorder reorders DOM and reports the move', () => {
    const container = window.document.createElement('div');
    for (const id of ['a', 'b', 'c']) {
        const el = window.document.createElement('div');
        el.dataset.itemId = id;
        container.appendChild(el);
    }
    const moves = [];
    attachDragReorder(container, { itemSelector: '[data-item-id]', onReorder: (...args) => moves.push(args) });
    const nodes = [...container.querySelectorAll('[data-item-id]')];
    assert.equal(nodes[0].getAttribute('draggable'), 'true');

    const store = {};
    const transfer = { setData: (k, v) => { store[k] = v; }, getData: (k) => store[k] };
    nodes[0].dispatchEvent(new window.Event('dragstart', { bubbles: true }));
    // happy-dom events do not carry dataTransfer; assign it directly.
    const start = new window.Event('dragstart', { bubbles: true });
    start.dataTransfer = transfer;
    nodes[0].dispatchEvent(start);
    const drop = new window.Event('drop', { bubbles: true, cancelable: true });
    drop.dataTransfer = transfer;
    nodes[2].dispatchEvent(drop);

    assert.deepEqual([...container.querySelectorAll('[data-item-id]')].map((n) => n.dataset.itemId), ['b', 'a', 'c']);
    assert.deepEqual(moves, [['a', 'c', false]]);
});

test('stored order survives corrupt data and reorders nodes', () => {
    window.localStorage.clear();
    assert.deepEqual(readStoredOrder('k'), []);
    window.localStorage.setItem('k', '{not json');
    assert.deepEqual(readStoredOrder('k'), []);
    writeStoredOrder('k', ['c', 'a']);
    assert.deepEqual(readStoredOrder('k'), ['c', 'a']);

    const container = window.document.createElement('div');
    for (const id of ['a', 'b', 'c']) {
        const el = window.document.createElement('div');
        el.dataset.collectionId = id;
        container.appendChild(el);
    }
    applyStoredOrder(container, '[data-collection-id]', 'k', 'collectionId');
    assert.deepEqual([...container.querySelectorAll('[data-collection-id]')].map((n) => n.dataset.collectionId), ['c', 'a', 'b']);
});
