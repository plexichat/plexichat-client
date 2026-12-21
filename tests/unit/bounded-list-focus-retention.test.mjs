// Focus-management regression for the shared windowed list (ui/bounded-list.js):
// a window swap reconciles rows by key, but surviving rows are re-appended
// through a detached fragment before container.replaceChildren(). That move
// detaches the node for a moment, so a row holding keyboard focus was blurred
// and focus fell back to <body> even though the exact same node stayed
// mounted. The swap must hand focus back to the surviving row.
// Scalar/attribute assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/ui/bounded-list.js');
const BoundedList = window.BoundedList;

function row(label) {
    const node = document.createElement('div');
    node.setAttribute('role', 'option');
    node.textContent = label;
    return node;
}

function setup() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientHeight', { value: 88, configurable: true });
    document.body.appendChild(container);
    const items = Array.from({ length: 200 }, (_, id) => ({ id }));
    BoundedList.render(container, items, {
        estimate: 44,
        buffer: 1,
        maxMounted: 8,
        getKey: (item) => String(item.id),
        createItem: (item) => row(`row ${item.id}`),
        selectedIndex: 0,
    });
    // 88px viewport at 44px/row mounts rows 0..2; scrolling 88px moves the
    // window to rows 1..4, so row 1 survives the swap.
    container.scrollTop = 88;
    return container;
}

const focusedIndex = () => document.activeElement?.dataset?.boundedIndex ?? null;

test('focus survives a window swap on a still-mounted keyed row', () => {
    const container = setup();
    const focused = container.querySelector('[data-bounded-index="1"]');
    assert.equal(Boolean(focused), true, 'row 1 is mounted before the swap');
    focused.focus();
    assert.equal(focusedIndex(), '1', 'row 1 holds focus before the swap');

    BoundedList.update(container);

    assert.equal(container.querySelector('[data-bounded-index="1"]') === focused, true,
        'row 1 is the same node after the swap');
    assert.equal(focused.isConnected, true, 'row 1 is still in the document');
    assert.equal(focusedIndex(), '1', 'focus stays on the surviving row, not <body>');
});

test('a swap never steals focus from outside the list', () => {
    const container = setup();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();

    BoundedList.update(container);

    assert.equal(document.activeElement === outside, true,
        'focus outside the list is untouched by the swap');
});

test('a swap that drops the focused row does not park focus on another row', () => {
    const container = setup();
    container.querySelector('[data-bounded-index="1"]').focus();

    // Jump to the end: row 1 leaves the mounted window entirely.
    BoundedList.setSelectedIndex(container, 199);
    BoundedList.update(container);

    assert.equal(container.querySelector('[data-bounded-index="1"]'), null,
        'the focused row was unmounted');
    assert.notEqual(focusedIndex(), '199',
        'focus is not forced onto a different row');
});
