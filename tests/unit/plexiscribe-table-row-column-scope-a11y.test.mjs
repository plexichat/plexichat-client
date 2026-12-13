// A11y regression (WCAG 1.3.1): the PlexiScribe table menu inserts rows and
// columns by cloning the reference cell's tag name. Inserting a row above the
// header row, or a column beside a scoped header, therefore produced <th>
// cells without a scope attribute, and assistive tech lost the column/row
// header association for the new cells. The clone must carry the tag and the
// scope together. Scalar/attribute assertions only -- no DOM deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { insertTableRow, insertTableColumn } = await import('../../src/js/plexiscribe/format.js');

function selectCell(cell) {
    window.getSelection = () => ({
        rangeCount: 1,
        anchorNode: cell,
        getRangeAt: () => ({ collapse() {} }),
        removeAllRanges() {},
        addRange() {},
    });
}

function buildTable() {
    const table = document.createElement('table');
    table.innerHTML =
        '<thead><tr><th scope="col">Name</th><th scope="col">Value</th></tr></thead>'
        + '<tbody><tr><th scope="row">a</th><td>1</td></tr></tbody>';
    document.body.appendChild(table);
    return table;
}

test('a row inserted through the header row keeps scope="col"', () => {
    const table = buildTable();
    selectCell(table.querySelector('thead th'));

    assert.equal(insertTableRow('above'), true);

    const headerRows = table.querySelectorAll('thead tr');
    assert.equal(headerRows.length, 2, 'the new row lands beside the header row');
    for (const th of headerRows[0].querySelectorAll('th')) {
        assert.equal(th.getAttribute('scope'), 'col', 'new header cells keep their column scope');
    }
});

test('a row inserted through a data row mirrors its cell kinds and scope', () => {
    const table = buildTable();
    selectCell(table.querySelector('tbody td'));

    assert.equal(insertTableRow('below'), true);

    const dataRows = table.querySelectorAll('tbody tr');
    assert.equal(dataRows.length, 2);
    const newRow = dataRows[1];
    const rowHeaders = newRow.querySelectorAll('th');
    assert.equal(rowHeaders.length, 1, 'the row header is cloned, not dropped');
    assert.equal(rowHeaders[0].getAttribute('scope'), 'row', 'row scope survives the clone');
    for (const td of newRow.querySelectorAll('td')) {
        assert.equal(td.hasAttribute('scope'), false, 'plain data cells get no invented scope');
    }
});

test('a column inserted beside a header keeps scope on the header cells', () => {
    const table = buildTable();
    selectCell(table.querySelector('tbody td'));

    assert.equal(insertTableColumn('right'), true);

    const headerCells = [...table.querySelectorAll('thead th')];
    assert.equal(headerCells.length, 3, 'the header row grows with the new column');
    for (const th of headerCells) {
        assert.equal(th.getAttribute('scope'), 'col');
    }
    const dataCells = [...table.querySelectorAll('tbody tr')[0].children];
    assert.equal(dataCells.length, 3);
    assert.equal(dataCells[2].tagName, 'TD', 'the data row keeps a plain cell');
    assert.equal(dataCells[2].hasAttribute('scope'), false);
});
