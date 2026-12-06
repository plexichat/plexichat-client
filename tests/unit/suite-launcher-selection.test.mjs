import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    applySelectionClick,
    getOrderedItemIds,
    isToggleModifier,
} = await import('../../src/js/suite/launcher/selection.js');

const ids = ['a', 'b', 'c', 'd', 'e'];

test('plain click is radio-like; clicking the sole item clears it', () => {
    let r = applySelectionClick({ itemId: 'b', orderedIds: ids });
    assert.deepEqual([...r.selection], ['b']);
    assert.equal(r.anchor, 'b');
    r = applySelectionClick({ itemId: 'd', orderedIds: ids, selection: r.selection, anchorId: r.anchor });
    assert.deepEqual([...r.selection], ['d']);
    r = applySelectionClick({ itemId: 'd', orderedIds: ids, selection: r.selection, anchorId: r.anchor });
    assert.equal(r.selection.size, 0);
});

test('ctrl/cmd click toggles membership without touching other items', () => {
    let r = applySelectionClick({ itemId: 'a', orderedIds: ids });
    r = applySelectionClick({ itemId: 'c', orderedIds: ids, selection: r.selection, anchorId: r.anchor, toggleKey: true });
    assert.deepEqual([...r.selection].sort(), ['a', 'c']);
    assert.equal(r.anchor, 'c');
    r = applySelectionClick({ itemId: 'a', orderedIds: ids, selection: r.selection, anchorId: r.anchor, toggleKey: true });
    assert.deepEqual([...r.selection], ['c']);
});

test('shift-click selects the inclusive range and keeps the anchor', () => {
    let r = applySelectionClick({ itemId: 'b', orderedIds: ids });
    r = applySelectionClick({ itemId: 'e', orderedIds: ids, selection: r.selection, anchorId: r.anchor, shiftKey: true });
    assert.deepEqual([...r.selection].sort(), ['b', 'c', 'd', 'e']);
    assert.equal(r.anchor, 'b');
    assert.deepEqual(r.range, ['b', 'c', 'd', 'e']);

    const back = applySelectionClick({ itemId: 'a', orderedIds: ids, selection: r.selection, anchorId: r.anchor, shiftKey: true });
    assert.deepEqual([...back.selection].sort(), ['a', 'b', 'c', 'd', 'e']);
    assert.equal(back.anchor, 'b', 'anchor unchanged by shift so ranges are stable');
});

test('shift-click with no anchor degrades to a plain selection', () => {
    const r = applySelectionClick({ itemId: 'c', orderedIds: ids, shiftKey: true, anchorId: null });
    assert.deepEqual([...r.selection], ['c']);
});

test('modifier helper and DOM ordering', () => {
    assert.equal(isToggleModifier({ ctrlKey: false, metaKey: true }), true);
    assert.equal(isToggleModifier({ ctrlKey: false, metaKey: false }), false);
    assert.equal(isToggleModifier(null), false);

    const window = new Window();
    globalThis.document = window.document;
    const root = window.document.createElement('div');
    for (const id of ['z', 'y', 'x']) {
        const el = window.document.createElement('div');
        el.dataset.stashSelect = '';
        el.dataset.itemId = id;
        root.appendChild(el);
    }
    assert.deepEqual(getOrderedItemIds(root), ['z', 'y', 'x']);
});
