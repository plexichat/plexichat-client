// Scalar/attribute regression coverage for the single tab stop in windowed
// lists. Assertions are counts, attribute strings and numeric indices only —
// no DOM deep-diff (see tests/unit/no-dom-deepdiff-assert.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/ui/bounded-list.js');
const BoundedList = window.BoundedList;
const { mountVirtualList } = await import('../../src/js/suite/launcher/virtual-grid.js');

function optionRow(label, attrs = {}) {
    const row = document.createElement('div');
    row.setAttribute('role', 'option');
    row.textContent = label;
    for (const [name, value] of Object.entries(attrs)) row.setAttribute(name, value);
    return row;
}

function tabStops(nodes) {
    return Array.from(nodes).filter((node) => node.getAttribute?.('tabindex') === '0');
}

// Scalar view of focus ownership (avoids comparing DOM nodes in an assertion).
function focusOwnerIs(node) {
    return document.activeElement === node;
}

function stopIndex(nodes, attribute) {
    const stops = tabStops(nodes);
    return stops.length === 1 ? Number(stops[0].dataset[attribute]) : -1;
}

test('bounded list keeps one navigable tab stop across arrow/Home/End and scroll swaps', () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientHeight', { value: 88, configurable: true });
    document.body.appendChild(container);

    const items = Array.from({ length: 200 }, (_, id) => ({ id }));
    const options = {
        estimate: 44,
        buffer: 1,
        maxMounted: 8,
        getKey: (item) => String(item.id),
        createItem: (item) => optionRow(`row ${item.id}`,
            item.id === 1 ? { 'aria-hidden': 'true' }
                : (item.id === 2 ? { 'aria-disabled': 'true' } : {})),
        selectedIndex: 0,
    };
    BoundedList.render(container, items, options);

    const rows = () => container.querySelectorAll('[role="option"]');
    assert.equal(tabStops(rows()).length, 1, 'exactly one tab stop while visible');
    assert.equal(stopIndex(rows(), 'boundedIndex'), 0,
        'disabled and aria-hidden options never hold the tab stop');

    // Arrow/End selection retargets the stop and scrolls the row into the next window.
    assert.equal(BoundedList.handleSelectionKey(container, 'End'), true);
    assert.equal(BoundedList.update(container).changed, true, 'End scrolled to a new window');
    assert.equal(tabStops(rows()).length, 1, 'still exactly one tab stop after the swap');
    assert.equal(stopIndex(rows(), 'boundedIndex'), 199,
        'the selected row stays focusable when it scrolls into the window');

    assert.equal(BoundedList.handleSelectionKey(container, 'Home'), true);
    BoundedList.update(container);
    assert.equal(stopIndex(rows(), 'boundedIndex'), 0, 'Home restores the first option');

    // The owning input keeps focus: moving the stop never calls focus() itself.
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    assert.equal(focusOwnerIs(input), true, 'input owns focus before selection');
    BoundedList.setSelectedIndex(container, 5);
    assert.equal(focusOwnerIs(input), true, 'selection leaves focus in the owning input');
});

test('virtual grid keeps one navigable tab stop across keys and scroll swaps', () => {
    const viewport = document.createElement('div');
    document.body.appendChild(viewport);
    let scrollTop = 0;
    const items = Array.from({ length: 200 }, (_, id) => ({ id }));
    const handle = mountVirtualList(viewport, items, (item) => optionRow(`item ${item.id}`,
        item.id === 1 ? { 'aria-hidden': 'true' }
            : (item.id === 2 ? { 'aria-disabled': 'true' } : {})), {
        rowHeight: 44,
        viewportHeight: 88,
        overscan: 1,
        maxNodes: 10,
        selectedIndex: 0,
        getScrollTop: () => scrollTop,
        setScrollTop: (value) => { scrollTop = value; },
    });

    const cards = () => viewport.querySelectorAll('[role="option"]');
    assert.equal(tabStops(cards()).length, 1, 'exactly one tab stop while visible');
    assert.equal(stopIndex(cards(), 'virtualIndex'), 0,
        'disabled and aria-hidden options are skipped');

    // An explicitly selected hidden row still leaves the stop on a visible one.
    handle.setSelectedIndex(1);
    assert.equal(stopIndex(cards(), 'virtualIndex'), 0, 'aria-hidden row is never the tab stop');

    assert.equal(handle.handleSelectionKey('End'), true);
    assert.equal(stopIndex(cards(), 'virtualIndex'), 199,
        'the selected row stays focusable after the window swap');

    assert.equal(handle.handleSelectionKey('ArrowUp'), true);
    assert.equal(stopIndex(cards(), 'virtualIndex'), 198, 'arrow keys move the single tab stop');

    assert.equal(handle.handleSelectionKey('Home'), true);
    assert.equal(stopIndex(cards(), 'virtualIndex'), 0, 'Home jumps to the first option');

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    assert.equal(focusOwnerIs(input), true, 'input owns focus before selection');
    handle.setSelectedIndex(5);
    assert.equal(focusOwnerIs(input), true, 'selection leaves focus in the owning input');
});
