// Perf regression for the local PlexiSum viewer's fill-handle drag preview.
// BEFORE: fill.js repainted the is-fill-target class on every cell of the
// preview rectangle on every mousemove (unthrottled DOM writes).
// AFTER: onFillMove coalesces the burst into one preview paint per animation
// frame; mouseup cancels a pending frame and applies the final drop directly.
// Scalar counters only: no DOM deep-diff, no timing assertions.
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
const { installFill } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/fill.js'
);

function harness() {
    document.body.innerHTML = '';
    frames = [];
    nextHandle = 1;
    let paintCalls = 0;
    let classWrites = 0;
    let lastBounds = null;
    let applied = null;
    const targets = [];
    const cellEls = new Map();
    for (let row = 0; row < 6; row += 1) {
        const td = document.createElement('td');
        td.setAttribute('data-cell', String(cellKey(row, 0)));
        document.body.appendChild(td);
        targets.push(td);
        cellEls.set(cellKey(row, 0), {
            classList: {
                add() { classWrites += 1; },
                remove() { classWrites += 1; },
            },
        });
    }
    const state = { cells: new Map() };
    const api = {
        cellFromEvent(event) {
            const td = event?.target?.closest?.('td[data-cell]');
            return td ? decodeCellKey(Number(td.dataset.cell)) : null;
        },
        commitWrites(writes) { applied = writes; },
    };
    const live = { fillTargetKeys: new Set(), fillDrag: null };
    installFill({ state, cellEls, api, live });
    const realPaint = api.paintFillTarget;
    api.paintFillTarget = (bounds) => {
        paintCalls += 1;
        lastBounds = bounds;
        realPaint(bounds);
    };
    live.fillDrag = {
        source: { rowStart: 0, columnStart: 0, rowEnd: 0, columnEnd: 0 },
        moved: false,
    };
    document.addEventListener('mousemove', api.onFillMove);
    document.addEventListener('mouseup', api.onFillUp);
    return {
        targets, live, api,
        paintCalls: () => paintCalls,
        classWrites: () => classWrites,
        lastBounds: () => lastBounds,
        applied: () => applied,
        dispose() {
            document.removeEventListener('mousemove', api.onFillMove);
            document.removeEventListener('mouseup', api.onFillUp);
        },
    };
}

function mouse(type, target, clientX = 100, clientY = 100) {
    target.dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX, clientY,
    }));
}

test('a 25-event fill drag burst paints the preview once on the next frame', () => {
    const h = harness();
    for (let i = 0; i < 25; i += 1) {
        mouse('mousemove', h.targets[i % 5], 100 + i * 4, 100 + i * 2);
    }
    assert.equal(frames.length, 1, '25 mousemove events queue exactly one frame');
    assert.equal(h.paintCalls(), 0, 'no preview paint inside the burst');
    assert.equal(h.classWrites(), 0, 'no DOM class write inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.paintCalls(), 1, 'exactly one preview paint after the frame');
    assert.equal(h.lastBounds().rowEnd, 4, 'last hovered cell wins');
    assert.ok(h.classWrites() >= 1, 'the single paint writes preview classes');
    mouse('mouseup', document, 0, 0);
    h.dispose();
});

test('mouseup cancels a pending frame and applies the drop cell directly', () => {
    const h = harness();
    mouse('mousemove', h.targets[2], 140, 120);
    assert.equal(frames.length, 1, 'one frame queued by the move');
    assert.equal(h.paintCalls(), 0, 'preview deferred until the frame');
    mouse('mouseup', h.targets[4], 200, 200);
    assert.equal(frames.length, 0, 'pending frame cancelled on mouseup');
    assert.equal(h.paintCalls(), 0, 'no preview paint after cancel');
    assert.equal(h.live.fillDrag, null, 'drag ended');
    assert.equal(h.live.fillTargetKeys.size, 0, 'preview cleared');
    assert.equal(h.applied().length, 4, 'rows 1..4 filled from the drop cell');
    assert.deepEqual(h.applied().map((w) => w.row), [1, 2, 3, 4]);
    for (let i = 0; i < 10; i += 1) mouse('mousemove', h.targets[1], 300 + i, 300);
    assert.equal(frames.length, 0, 'no frames after the drag ends');
    assert.equal(h.paintCalls(), 0, 'no paints after the drag ends');
    h.dispose();
});

test('a fresh drag queues a new frame and paints at most once per burst', () => {
    const h = harness();
    mouse('mousemove', h.targets[1], 120, 110);
    assert.equal(flushFrames(), 1);
    assert.equal(h.paintCalls(), 1);
    mouse('mouseup', document, 0, 0);
    h.live.fillDrag = {
        source: { rowStart: 0, columnStart: 0, rowEnd: 0, columnEnd: 0 },
        moved: false,
    };
    document.addEventListener('mousemove', h.api.onFillMove);
    document.addEventListener('mouseup', h.api.onFillUp);
    for (let i = 0; i < 12; i += 1) mouse('mousemove', h.targets[3], 400 + i, 400);
    assert.equal(frames.length, 1, 'second burst queues exactly one fresh frame');
    assert.equal(h.paintCalls(), 1, 'no paint inside the second burst');
    assert.equal(flushFrames(), 1);
    assert.equal(h.paintCalls(), 2, 'one paint after the second frame');
    assert.equal(h.lastBounds().rowEnd, 3, 'second burst last hovered cell wins');
    mouse('mouseup', document, 0, 0);
    h.dispose();
});
