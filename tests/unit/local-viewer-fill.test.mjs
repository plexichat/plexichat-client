import test from 'node:test';
import assert from 'node:assert/strict';
import {
    fireKeydown,
    fireMouseDown,
    fireMouseMove,
    fireMouseUp,
    mountViewer,
    viewportCells,
} from './local-viewer-fixture.mjs';

test('fill-drag replicates the selection down and right', async () => {
    const { handle, host, view, root, td } = await mountViewer([[0, 0, 10], [1, 0, 20]]);

    // Select A1:A2 (two-row source), then drag the fill handle to C1.
    fireMouseDown(td(0, 0));
    fireMouseDown(td(1, 0), { shiftKey: true });

    const fillHandle = host.querySelector('.plexisum-fill-handle');
    assert.ok(fillHandle, 'the fill handle exists');
    fireMouseDown(fillHandle);
    fireMouseMove(td(0, 1));
    fireMouseMove(td(0, 2));
    fireMouseUp(td(0, 2));

    // B1 tiles A1 (10), B2 tiles A2 (20), C1 tiles A1 (10), C2 tiles A2 (20).
    assert.equal(td(0, 1).textContent, '10');
    assert.equal(td(1, 1).textContent, '20');
    assert.equal(td(0, 2).textContent, '10');
    assert.equal(td(1, 2).textContent, '20');
    assert.equal(td(0, 0).textContent, '10', 'the source is untouched');

    const cells = viewportCells(handle, { rowStart: 0, rowEnd: 2, columnStart: 0, columnEnd: 3 });
    assert.equal(cells['0:2'].value, 10);
    assert.equal(cells['1:2'].value, 20);

    // Undo removes the filled cells in one step.
    fireKeydown(root, 'z', { ctrlKey: true });
    assert.equal(td(0, 2).textContent, '');
    assert.equal(td(0, 0).textContent, '10');

    view.dispose();
    host.remove();
});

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
