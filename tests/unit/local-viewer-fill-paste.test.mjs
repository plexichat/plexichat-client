import test from 'node:test';
import assert from 'node:assert/strict';
import {
    fireKeydown,
    fireMouseDown,
    mountViewer,
    viewportCells,
} from './local-viewer-fixture.mjs';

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
