import test from 'node:test';
import assert from 'node:assert/strict';
import {
    fireClick,
    fireKeydown,
    fireMouseDown,
    mountViewer,
    parseClipboardGrid,
    splitTsvRow,
    viewportCells,
} from './local-viewer-fixture.mjs';

test('splitTsvRow and parseClipboardGrid handle tabs, newlines, and quoted cells', () => {
    assert.deepEqual(splitTsvRow('a\tb\tc'), ['a', 'b', 'c']);
    assert.deepEqual(splitTsvRow(''), ['']);
    assert.deepEqual(splitTsvRow('"tab\there"\tnext'), ['tab\there', 'next']);
    assert.deepEqual(splitTsvRow('"quote""d"'), ['quote"d']);
    assert.deepEqual(parseClipboardGrid('10\t20\n30\t40'), [['10', '20'], ['30', '40']]);
    assert.deepEqual(parseClipboardGrid('1'), [['1']]);
    assert.deepEqual(parseClipboardGrid(''), []);
    // CRLF payloads from Windows Excel paste normalize like LF.
    assert.deepEqual(parseClipboardGrid('1\t2\r\n3\t4'), [['1', '2'], ['3', '4']]);
});

test('copy of a multi-cell range pastes types and formulas at the target', async () => {
    // A1=10, B1=20, B2=formula A1*4.
    const { handle, host, view, root, td } = await mountViewer([
        [0, 0, 10],
        [0, 1, 20],
        { row: 1, column: 1, valueType: 'formula', formula: 'A1*4' },
    ]);

    // Select A1, then shift+click B2 → A1:B2 range.
    fireMouseDown(td(0, 0));
    fireMouseDown(td(1, 1), { shiftKey: true });
    assert.ok(td(0, 0).classList.contains('is-selected'));
    assert.ok(td(1, 1).classList.contains('is-selected'), 'range selection covers B2');

    fireKeydown(root, 'c', { ctrlKey: true });
    assert.equal(td(0, 1).textContent, '20');

    // Paste at C1 → C1=10, D1=20, C2=blank, D2=formula A1*4 computed as 40.
    fireClick(td(2, 0));
    fireKeydown(root, 'v', { ctrlKey: true });

    assert.equal(td(2, 0).textContent, '10');
    assert.equal(td(2, 1).textContent, '20');
    assert.equal(td(3, 1).textContent, '40', 'pasted formula computes locally');

    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 4, columnStart: 0, columnEnd: 4 });
    assert.equal(cells['2:0'].value, 10);
    assert.equal(cells['2:1'].value, 20);
    assert.equal(cells['3:1'].value_type, 'formula', 'internal paste preserves the formula type');
    assert.equal(cells['3:1'].formula, 'A1*4');

    // Undo removes the whole pasted block in one step; redo restores it.
    fireKeydown(root, 'z', { ctrlKey: true });
    assert.equal(td(2, 0).textContent, '', 'undo clears the pasted block');
    assert.equal(td(3, 1).textContent, '');
    fireKeydown(root, 'z', { ctrlKey: true, shiftKey: true });
    assert.equal(td(2, 0).textContent, '10', 'redo re-applies the paste');
    assert.equal(td(3, 1).textContent, '40');

    view.dispose();
    host.remove();
});

test('a single copied cell pasted over a range fills the whole selection', async () => {
    const { handle, host, view, root, td } = await mountViewer([[0, 0, 7]]);

    fireMouseDown(td(0, 0));
    fireKeydown(root, 'c', { ctrlKey: true });

    // Select C1:D2 and paste: the 1×1 copy tiles across the selection.
    fireMouseDown(td(2, 0));
    fireMouseDown(td(3, 1), { shiftKey: true });
    fireKeydown(root, 'v', { ctrlKey: true });

    for (const [row, col] of [[2, 0], [2, 1], [3, 0], [3, 1]]) {
        assert.equal(td(row, col).textContent, '7', `fill paste lands in ${row}:${col}`);
    }
    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 4, columnStart: 0, columnEnd: 2 });
    assert.equal(cells['2:0'].value, 7);
    assert.equal(cells['3:1'].value, 7);

    view.dispose();
    host.remove();
});
