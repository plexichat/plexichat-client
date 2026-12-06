import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    SORTABLE_COLUMNS,
    getNextSort,
    fileCardLabel,
    createAccessibleFileCard,
    createSortableHeader,
} = await import('../../src/js/suite/apps/plexistash/file-card.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function key(el, value) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
}

test('getNextSort flips direction for the active column and starts ascending for a new one', () => {
    assert.deepEqual(getNextSort('name', 'ascending', 'name'), { key: 'name', direction: 'descending' });
    assert.deepEqual(getNextSort('name', 'descending', 'name'), { key: 'name', direction: 'ascending' });
    assert.deepEqual(getNextSort('name', 'descending', 'size'), { key: 'size', direction: 'ascending' });
});

test('fileCardLabel includes title, type and selection state', () => {
    assert.equal(fileCardLabel({ title: 'report.pdf', item_type: 'file' }), 'report.pdf, file');
    assert.equal(fileCardLabel({ title: 'note', item_type: 'note' }, { selected: true }), 'note, note, selected');
    assert.equal(fileCardLabel(null), 'Untitled item, file');
});

test('createAccessibleFileCard exposes role, aria-selected, aria-label and keyboard activation', () => {
    const activated = [];
    const card = createAccessibleFileCard({
        item: { id: 42, title: 'photo.png', item_type: 'file' },
        onActivate: (item) => activated.push(item.id),
    });
    assert.equal(card.getAttribute('role'), 'option');
    assert.equal(card.getAttribute('aria-selected'), 'false');
    assert.equal(card.getAttribute('aria-label'), 'photo.png, file');
    assert.equal(card.tabIndex, -1);
    assert.ok(card.querySelector('input[type="checkbox"][aria-label="Select photo.png"]'));

    key(card, 'Enter');
    key(card, ' ');
    assert.deepEqual(activated, [42, 42]);
    click(card.querySelector('.plexistash-file-main'));
    assert.deepEqual(activated, [42, 42, 42]);
});

test('selection checkbox updates aria-selected and notifies callers', () => {
    const changes = [];
    const card = createAccessibleFileCard({
        item: { id: 7, title: 'a.txt' },
        selected: false,
        onSelect: (id, selected) => changes.push([id, selected]),
    });
    const checkbox = card.querySelector('input[type="checkbox"]');
    checkbox.checked = true;
    checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(card.getAttribute('aria-selected'), 'true');
    assert.ok(card.classList.contains('is-selected'));
    assert.deepEqual(changes, [[7, true]]);
});

test('createSortableHeader marks the active column with aria-sort and reports direction', () => {
    const sorted = [];
    const header = createSortableHeader({
        sort: 'name', direction: 'ascending', onSort: (key, dir) => sorted.push([key, dir]),
    });
    const cells = header.querySelectorAll('[role="columnheader"]');
    assert.equal(cells.length, 3);
    assert.deepEqual(SORTABLE_COLUMNS.map((c) => c.key), ['name', 'modified', 'size']);
    assert.equal(cells[0].getAttribute('aria-sort'), 'ascending');
    assert.equal(cells[1].getAttribute('aria-sort'), 'none');
    assert.equal(cells[0].querySelector('button').textContent.includes('↑'), true);

    click(cells[0].querySelector('button'));
    assert.deepEqual(sorted, [['name', 'descending']]);
    click(cells[2].querySelector('button'));
    assert.deepEqual(sorted[1], ['size', 'ascending']);
});
