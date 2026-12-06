import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showInsertTable } = await import(
    '../../src/js/plexiscribe/dialogs.js'
);

test('insert-table size grid exposes table, row and cell semantics', () => {
    document.body.innerHTML = '';
    showInsertTable({}, 3, 3);

    const grid = document.querySelector('.table-grid');
    assert.ok(Boolean(grid), 'the size picker grid must be rendered');
    assert.equal(grid.getAttribute('role'), 'grid');
    assert.ok((grid.getAttribute('aria-label') || '').trim().length > 0);

    const rows = Array.from(grid.querySelectorAll('.table-grid-row'));
    assert.ok(rows.length > 0, 'the grid must expose rows');
    assert.ok(rows.every((row) => row.getAttribute('role') === 'row'));

    const cells = Array.from(grid.querySelectorAll('.table-grid-cell'));
    assert.ok(cells.length > 0, 'the grid must expose cells');
    assert.ok(
        cells.every((cell) => cell.getAttribute('role') === 'gridcell'),
        'every cell must declare role="gridcell"',
    );
    assert.ok(
        cells.every((cell) => (cell.getAttribute('aria-label') || '').trim().length > 0),
        'every cell must expose an accessible name',
    );
    assert.ok(
        cells.every((cell) => ['true', 'false'].includes(cell.getAttribute('aria-selected'))),
        'every cell must expose its selected state',
    );
});

test('generated insert-table markup uses scoped column headers', async () => {
    const source = await readFile(
        new URL('../../src/js/plexiscribe/dialogs.js', import.meta.url),
        'utf8',
    );
    assert.ok(
        source.includes('<table aria-label="Inserted table"'),
        'generated tables must expose an accessible name',
    );
    assert.ok(
        source.includes('<th scope="col">Header</th>'),
        'generated header cells must declare scope="col"',
    );
    assert.doesNotMatch(
        source,
        /<th>Header<\/th>/,
        'generated header cells must not omit scope',
    );
});
