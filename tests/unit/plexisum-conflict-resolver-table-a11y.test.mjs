import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { renderConflictResolver } = await import(
    '../../src/js/suite/apps/plexisum/workspace-conflict.js'
);

const cell = (row, column, value) => ({ row, column, value_type: 'text', value });
function conflicts() {
    return [
        { key: '0:0', row: 0, column: 0, address: 'A1', local: cell(0, 0, 'mine'), server: cell(0, 0, 'theirs'), localText: 'mine', serverText: 'theirs' },
        { key: '0:1', row: 0, column: 1, address: 'B1', local: cell(0, 1, 'local2'), server: cell(0, 1, 'server2'), localText: 'local2', serverText: 'server2' },
    ];
}

/** Scalar/boolean probe: does <table> expose an accessible name? No DOM deep-diff. */
function tableIsNamed(table) {
    if (!table) return false;
    const label = (table.getAttribute('aria-label') || '').trim();
    const labelledBy = (table.getAttribute('aria-labelledby') || '').trim();
    const caption = (table.querySelector('caption')?.textContent || '').trim();
    return Boolean(label || labelledBy || caption);
}

test('conflict resolver data table has an accessible name', () => {
    const overlay = renderConflictResolver({ conflicts: conflicts(), onResolve: () => {} });
    const tables = overlay.querySelectorAll('table');
    assert.equal(tables.length, 1, 'resolver renders exactly one data table');
    const table = tables[0];
    assert.ok(tableIsNamed(table),
        'conflict resolver data table must expose an accessible name (aria-label, aria-labelledby, or caption)');
});

/** Scalar/boolean probe: every <th> declares a col/row scope. No DOM deep-diff. */
function headersAreScoped(table) {
    const headers = Array.from(table?.querySelectorAll('th') || []);
    return headers.length > 0 && headers.every(
        (th) => ['col', 'row'].includes((th.getAttribute('scope') || '').toLowerCase()),
    );
}

test('conflict resolver data table declares column scope on every header cell', () => {
    const overlay = renderConflictResolver({ conflicts: conflicts(), onResolve: () => {} });
    const table = overlay.querySelector('table');
    const headers = table.querySelectorAll('th');
    assert.equal(headers.length, 4, 'resolver renders four column headers');
    assert.ok(headersAreScoped(table), 'every conflict resolver <th> must declare scope="col"');
});
