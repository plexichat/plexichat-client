// Perf regression for the local PlexiSum viewer's range-drag handler.
// BEFORE: local-viewer.js called api.selectCell() on every mousemove, and that
// forces layout (scrollIntoView) and repaints the selection per event.
// AFTER: selection-drag.js coalesces the burst into one update per frame and
// paints the final drop cell once on mouseup. Scalar counters only: no DOM
// deep-diff, no timing assertions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

let frames = [];
let nextHandle = 1;
globalThis.requestAnimationFrame = (cb) => {
    const handle = nextHandle++;
    frames.push({ handle, cb });
    return handle;
};
globalThis.cancelAnimationFrame = (handle) => {
    frames = frames.filter((f) => f.handle !== handle);
};
function flushFrames() {
    const pending = frames;
    frames = [];
    for (const f of pending) f.cb();
    return pending.length;
}

const { cellKey, decodeCellKey } = await import(
    '../../src/js/suite/apps/plexisum/sheet-coords.js'
);
const { installSelectionDrag } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/selection-drag.js'
);

function harness() {
    document.body.innerHTML = '';
    frames = [];
    nextHandle = 1;
    const gridWrap = document.createElement('div');
    document.body.appendChild(gridWrap);
    const cells = [0, 1, 2, 3, 4].map((row) => {
        const td = document.createElement('td');
        td.setAttribute('data-cell', String(cellKey(row, 0)));
        gridWrap.appendChild(td);
        return td;
    });
    let selectCalls = 0;
    let lastSelected = null;
    let layoutReads = 0;
    const api = {
        finishEdit() {},
        cellFromEvent(event) {
            const td = event?.target?.closest?.('td[data-cell]');
            if (!td) return null;
            return decodeCellKey(Number(td.dataset.cell));
        },
        selectCell(row, col) {
            selectCalls += 1;
            lastSelected = { row, col };
            layoutReads += 1; // stands in for scrollIntoView + repaint
        },
    };
    const live = { dragState: null, activeEdit: null, suppressClick: false };
    let focusCalls = 0;
    const root = { focus() { focusCalls += 1; } };
    const dispose = installSelectionDrag({
        api, live, gridWrap, root,
        showSelected() {},
    });
    return {
        cells, live, dispose,
        selectCalls: () => selectCalls,
        lastSelected: () => lastSelected,
        layoutReads: () => layoutReads,
        focusCalls: () => focusCalls,
    };
}

function mouse(type, target, clientX, clientY) {
    target.dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX, clientY,
    }));
}

test('a 25-event drag burst queues one frame and defers every selection paint', () => {
    const h = harness();
    mouse('mousedown', h.cells[0], 100, 100);
    assert.equal(h.selectCalls(), 1, 'mousedown selects once');
    assert.equal(h.focusCalls(), 1, 'mousedown focuses the grid');
    assert.equal(frames.length, 0, 'mousedown queues no frame');
    for (let i = 1; i <= 25; i += 1) {
        mouse('mousemove', h.cells[i % 4], 100 + i * 4, 100 + i * 2);
    }
    assert.equal(frames.length, 1, '25 mousemove events queue exactly one frame');
    assert.equal(h.selectCalls(), 1, 'no selectCell inside the burst');
    assert.equal(h.layoutReads(), 1, 'no layout read inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.selectCalls(), 2, 'exactly one paint after the frame');
    assert.equal(h.layoutReads(), 2, 'exactly one layout read after the frame');
    assert.deepEqual(h.lastSelected(), { row: 1, col: 0 }, 'last mousemove wins');
    mouse('mouseup', document, 0, 0);
    assert.equal(h.selectCalls(), 2, 'mouseup does not repaint an already flushed cell');
    assert.equal(h.live.suppressClick, true);
    assert.equal(h.live.dragState, null);
    h.dispose();
});

test('mouseup while a frame is pending flushes once and cancels the frame', () => {
    const h = harness();
    mouse('mousedown', h.cells[0], 100, 100);
    assert.equal(h.selectCalls(), 1);
    mouse('mousemove', h.cells[2], 140, 120);
    assert.equal(frames.length, 1);
    assert.equal(h.selectCalls(), 1, 'no paint inside the burst');
    mouse('mouseup', document, 0, 0);
    assert.equal(frames.length, 0, 'pending frame cancelled on mouseup');
    assert.equal(h.selectCalls(), 2, 'final cell painted exactly once on mouseup');
    assert.deepEqual(h.lastSelected(), { row: 2, col: 0 });
    assert.equal(flushFrames(), 0, 'cancelled frame never runs');
    for (let i = 0; i < 10; i += 1) mouse('mousemove', h.cells[1], 200 + i, 200);
    assert.equal(frames.length, 0, 'no frames after the drag ends');
    assert.equal(h.selectCalls(), 2, 'no paints after the drag ends');
    h.dispose();
});

test('sub-threshold moves are ignored and a later burst schedules a fresh frame', () => {
    const h = harness();
    mouse('mousedown', h.cells[0], 100, 100);
    mouse('mousemove', h.cells[1], 101, 101);
    assert.equal(frames.length, 0, 'sub-threshold move schedules nothing');
    assert.equal(h.selectCalls(), 1);
    mouse('mousemove', h.cells[2], 140, 100);
    assert.equal(frames.length, 1, 'real drag move queues a frame');
    assert.equal(flushFrames(), 1);
    assert.equal(h.selectCalls(), 2);
    mouse('mouseup', document, 0, 0);
    mouse('mousedown', h.cells[0], 100, 100);
    assert.equal(h.selectCalls(), 3, 'new mousedown selects');
    mouse('mousemove', h.cells[3], 130, 100);
    assert.equal(frames.length, 1, 'new burst queues a fresh frame');
    assert.equal(h.selectCalls(), 3, 'no paint before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(h.selectCalls(), 4);
    mouse('mouseup', document, 0, 0);
    h.dispose();
});
