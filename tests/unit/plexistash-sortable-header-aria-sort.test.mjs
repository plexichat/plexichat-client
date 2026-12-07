import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createSortableHeader } = await import(
    '../../src/js/suite/apps/plexistash/file-card.js'
);

function columns(header) {
    return Array.from(header.querySelectorAll('[role="columnheader"]'));
}

function click(el) {
    el.dispatchEvent(
        new window.MouseEvent('click', { bubbles: true, cancelable: true }),
    );
}

test('sortable header exposes aria-sort on every column at render time', () => {
    const header = createSortableHeader({ sort: 'name', direction: 'ascending' });
    const cells = columns(header);
    assert.equal(cells.length, 3);
    assert.equal(cells[0].getAttribute('aria-sort'), 'ascending');
    assert.equal(cells[1].getAttribute('aria-sort'), 'none');
    assert.equal(cells[2].getAttribute('aria-sort'), 'none');
});

test('aria-sort updates to the new direction when the active header is clicked', () => {
    const header = createSortableHeader({ sort: 'name', direction: 'ascending' });
    const cells = columns(header);
    click(cells[0].querySelector('button'));
    assert.equal(cells[0].getAttribute('aria-sort'), 'descending');
    assert.equal(cells[1].getAttribute('aria-sort'), 'none');
    click(cells[0].querySelector('button'));
    assert.equal(cells[0].getAttribute('aria-sort'), 'ascending');
});

test('aria-sort moves to the newly sorted column and clears the previous one', () => {
    const header = createSortableHeader({ sort: 'name', direction: 'ascending' });
    const cells = columns(header);
    click(cells[2].querySelector('button'));
    assert.equal(cells[2].getAttribute('aria-sort'), 'ascending');
    assert.equal(cells[0].getAttribute('aria-sort'), 'none');
    click(cells[2].querySelector('button'));
    assert.equal(cells[2].getAttribute('aria-sort'), 'descending');
    assert.equal(cells[0].getAttribute('aria-sort'), 'none');
});
