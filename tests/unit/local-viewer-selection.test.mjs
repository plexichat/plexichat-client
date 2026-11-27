import test from 'node:test';
import assert from 'node:assert/strict';
import {
    fireKeydown,
    fireMouseDown,
    mountViewer,
    viewportCells,
} from './local-viewer-fixture.mjs';

test('shift+arrow extends the selection for range copy', async () => {
    const { handle, host, view, root, td } = await mountViewer([[0, 0, 'a'], [0, 1, 'b']]);

    fireMouseDown(td(0, 0));
    fireKeydown(root, 'ArrowRight', { shiftKey: true });
    assert.ok(td(0, 1).classList.contains('is-selected'), 'shift+arrow extends the range');

    fireKeydown(root, 'c', { ctrlKey: true });
    fireMouseDown(td(1, 0));
    fireKeydown(root, 'v', { ctrlKey: true });

    assert.equal(td(1, 0).textContent, 'a');
    assert.equal(td(1, 1).textContent, 'b');
    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 2 });
    assert.equal(cells['1:0'].value, 'a');
    assert.equal(cells['1:1'].value, 'b');

    view.dispose();
    host.remove();
});
