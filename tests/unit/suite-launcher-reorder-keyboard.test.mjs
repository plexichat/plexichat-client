import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { attachDragReorder } = await import('../../src/js/suite/launcher/reorder.js');

function makeList() {
    const container = window.document.createElement('div');
    for (const id of ['a', 'b', 'c']) {
        const el = window.document.createElement('div');
        el.dataset.itemId = id;
        el.tabIndex = 0;
        container.appendChild(el);
    }
    return container;
}

// Launcher cards render as plain <article>/<div> nodes with no tabindex.
function makeUnfocusableList() {
    const container = window.document.createElement('div');
    for (const id of ['a', 'b', 'c']) {
        const el = window.document.createElement('article');
        el.dataset.itemId = id;
        container.appendChild(el);
    }
    return container;
}

// Scalar projection only: no deep-diff of happy-dom DOM objects.
function orderOf(container) {
    return [...container.querySelectorAll('[data-item-id]')].map((n) => n.dataset.itemId).join(',');
}

function key(node, init) {
    node.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('Alt+ArrowUp/Down reorders a drag-only list without a mouse', () => {
    const container = makeList();
    const moves = [];
    attachDragReorder(container, {
        itemSelector: '[data-item-id]',
        onReorder: (...args) => moves.push(args),
    });
    const c = () => container.querySelector('[data-item-id="c"]');

    key(c(), { key: 'ArrowUp', altKey: true });
    assert.equal(orderOf(container), 'a,c,b', 'Alt+ArrowUp moves the item before its previous sibling');
    assert.equal(moves.length, 1, 'one reorder reported');
    assert.equal(String(moves[0][0]), 'c', 'from id');
    assert.equal(String(moves[0][1]), 'b', 'to id');
    assert.equal(Boolean(moves[0][2]), false, 'placed before target');

    key(c(), { key: 'ArrowDown', altKey: true });
    assert.equal(orderOf(container), 'a,b,c', 'Alt+ArrowDown moves the item after its next sibling');
    assert.equal(moves.length, 2, 'second reorder reported');
    assert.equal(String(moves[1][0]), 'c', 'from id');
    assert.equal(String(moves[1][1]), 'b', 'to id');
    assert.equal(Boolean(moves[1][2]), true, 'placed after target');
});

test('plain and non-Alt modifier arrows never reorder', () => {
    const container = makeList();
    const moves = [];
    attachDragReorder(container, {
        itemSelector: '[data-item-id]',
        onReorder: (...args) => moves.push(args),
    });
    const c = container.querySelector('[data-item-id="c"]');
    key(c, { key: 'ArrowUp' });
    key(c, { key: 'ArrowDown', ctrlKey: true });
    key(c, { key: 'ArrowUp', shiftKey: true });
    assert.equal(orderOf(container), 'a,b,c', 'no reorder without Alt');
    assert.equal(moves.length, 0, 'no callback without Alt');
});

test('Alt+Arrow at a list boundary is a no-op', () => {
    const container = makeList();
    const moves = [];
    attachDragReorder(container, {
        itemSelector: '[data-item-id]',
        onReorder: (...args) => moves.push(args),
    });
    key(container.querySelector('[data-item-id="a"]'), { key: 'ArrowUp', altKey: true });
    key(container.querySelector('[data-item-id="c"]'), { key: 'ArrowDown', altKey: true });
    assert.equal(orderOf(container), 'a,b,c', 'boundaries unchanged');
    assert.equal(moves.length, 0, 'no callback at boundaries');
});

test('reorderable items gain a tab stop and a polite live region is installed', () => {
    const container = makeUnfocusableList();
    const cleanup = attachDragReorder(container, { itemSelector: '[data-item-id]' });
    for (const node of container.querySelectorAll('[data-item-id]')) {
        assert.equal(node.tabIndex, 0, 'a keyboard user can focus the reorderable item');
    }
    const live = container.querySelector('[aria-live]');
    assert.ok(live, 'a live region is present');
    assert.equal(live.getAttribute('aria-live'), 'polite');
    assert.equal(live.getAttribute('role'), 'status');
    cleanup();
    assert.equal(container.querySelector('[aria-live]'), null, 'cleanup removes the live region');
});

test('reorderable items advertise the Alt+Arrow move shortcuts and cleanup removes them', () => {
    const container = makeUnfocusableList();
    const cleanup = attachDragReorder(container, { itemSelector: '[data-item-id]' });
    for (const node of container.querySelectorAll('[data-item-id]')) {
        assert.equal(
            node.getAttribute('aria-keyshortcuts'),
            'Alt+ArrowUp Alt+ArrowLeft Alt+ArrowDown Alt+ArrowRight',
            'the keyboard reorder keys are documented to assistive tech',
        );
    }
    cleanup();
    for (const node of container.querySelectorAll('[data-item-id]')) {
        assert.equal(node.hasAttribute('aria-keyshortcuts'), false, 'cleanup removes the advertised shortcuts');
    }
});

test('a keyboard reorder is announced through the live region', () => {
    const container = makeList();
    attachDragReorder(container, { itemSelector: '[data-item-id]' });
    const live = container.querySelector('[aria-live]');
    key(container.querySelector('[data-item-id="c"]'), { key: 'ArrowUp', altKey: true });
    assert.equal(live.textContent, 'Moved c before b', 'moving up is spoken');
    key(container.querySelector('[data-item-id="c"]'), { key: 'ArrowDown', altKey: true });
    assert.equal(live.textContent, 'Moved c after b', 'moving down is spoken');
});
