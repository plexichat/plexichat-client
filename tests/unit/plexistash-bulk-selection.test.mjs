import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    getSelectionRange,
    applyShiftSelection,
    toggleSelectAll,
    isSelectAllShortcut,
    createBulkSelection,
    renderSelectAllCheckbox,
} = await import('../../src/js/suite/apps/plexistash/bulk-selection.js');

const items = [{ id: 1 }, { id: '2' }, { id: 3 }, { id: 4 }];

test('getSelectionRange returns the inclusive visible range in either direction', () => {
    assert.deepEqual(getSelectionRange(items, 1, 3), ['1', '2', '3']);
    assert.deepEqual(getSelectionRange(items, 4, 2), ['2', '3', '4']);
    assert.deepEqual(getSelectionRange(items, 9, 2), [], 'unknown anchor yields no range');
    assert.deepEqual(getSelectionRange([1, 2, 3], 1, 3), ['1', '2', '3']);
});

test('applyShiftSelection unions the range without mutating the input', () => {
    const original = new Set(['9']);
    const next = applyShiftSelection({ items, anchorId: 2, targetId: 4, selected: original });
    assert.deepEqual([...next].sort(), ['2', '3', '4', '9']);
    assert.deepEqual([...original], ['9'], 'original set unchanged');
});

test('toggleSelectAll selects all, then clears, and ignores empty lists', () => {
    const all = toggleSelectAll({ items, selected: new Set() });
    assert.deepEqual([...all], ['1', '2', '3', '4']);
    const none = toggleSelectAll({ items, selected: all });
    assert.equal(none.size, 0);
    assert.equal(toggleSelectAll({ items: [], selected: new Set(['x']) }).size, 1);
});

test('isSelectAllShortcut accepts Ctrl/Cmd+A only', () => {
    assert.equal(isSelectAllShortcut({ key: 'a', ctrlKey: true }), true);
    assert.equal(isSelectAllShortcut({ key: 'A', metaKey: true }), true);
    assert.equal(isSelectAllShortcut({ key: 'a', altKey: true, ctrlKey: true }), false);
    assert.equal(isSelectAllShortcut({ key: 'b', ctrlKey: true }), false);
    assert.equal(isSelectAllShortcut({ key: 'a' }), false);
});

test('createBulkSelection toggles single items and shifts a range from the anchor', () => {
    const changes = [];
    const sel = createBulkSelection({ items, onChange: (s) => changes.push([...s]) });
    sel.toggle(1);
    assert.deepEqual([...sel.selected], ['1']);
    assert.equal(sel.anchorId, '1');
    sel.toggle(4, { shiftKey: true });
    assert.deepEqual([...sel.selected].sort(), ['1', '2', '3', '4']);
    sel.toggle(2);
    assert.deepEqual([...sel.selected].sort(), ['1', '3', '4']);
    assert.equal(sel.anchorId, '2');
    sel.clear();
    assert.equal(sel.size, 0);
    assert.equal(sel.anchorId, null);
    assert.equal(changes.length, 4);
});

test('createBulkSelection keeps only ids still present after setItems', () => {
    const sel = createBulkSelection({ items });
    sel.select(2);
    sel.select(4);
    sel.setItems([{ id: 4 }, { id: 5 }]);
    assert.deepEqual([...sel.selected], ['4']);
    assert.equal(sel.anchorId, '4', 'an anchor that still exists is preserved');
    sel.selectAll();
    assert.deepEqual([...sel.selected].sort(), ['4', '5']);
});

test('renderSelectAllCheckbox reflects selection state and drives the controller', () => {
    const sel = createBulkSelection({ items });
    const checkbox = renderSelectAllCheckbox({ controller: sel, label: 'Select all' });
    assert.equal(checkbox.getAttribute('aria-label'), 'Select all');
    assert.equal(checkbox.checked, false);
    assert.equal(checkbox.indeterminate, false);

    sel.select(1);
    const partial = renderSelectAllCheckbox({ controller: sel });
    assert.equal(partial.indeterminate, true);

    checkbox.checked = true;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(sel.size, 4);
    assert.equal(checkbox.checked, true);
    assert.equal(checkbox.indeterminate, false);

    checkbox.checked = false;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(sel.size, 0);
});
