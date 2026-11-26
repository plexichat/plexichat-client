// Regression: the whiteboard minimap drag handler must coalesce its
// layout-reading, canvas-writing pointermove work into one animation frame.
// Scalar / attribute assertions only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
globalThis.window = { devicePixelRatio: 1 };
function flushFrames() {
    const pending = frames;
    frames = [];
    for (const f of pending) f.cb();
    return pending.length;
}

const { createMinimapNotes } = await import('../../src/js/whiteboard/minimap-notes.js');

function setup() {
    frames = [];
    let rectCalls = 0;
    let redrawCalls = 0;
    const mini = {
        width: 200,
        height: 120,
        getBoundingClientRect() {
            rectCalls += 1;
            return { left: 10, top: 20, width: 200, height: 120 };
        },
    };
    const state = {
        canvas: { width: 800, height: 600 },
        view: { zoom: 1, panX: 0, panY: 0 },
        strokes: [],
        shapes: [],
        images: [],
        textElements: [],
        minimapVisible: false,
    };
    const ctx = {
        MODAL_ID: 'mm',
        state,
        $: (id) => (id === 'mm-minimap' ? mini : null),
        redraw: () => { redrawCalls += 1; },
        allSelectables: () => [{ bounds: { x: 0, y: 0, w: 100, h: 100 } }],
        replayStrokes: () => {},
        shapeBounds: (s) => s.bounds,
        textBounds: (t) => t.bounds,
        persistSnapshot: () => {},
        broadcastOp: () => {},
        nextTemplateId: () => '',
        currentUserId: () => 'u',
        currentUserName: () => 'u',
    };
    const api = createMinimapNotes(ctx);
    return { api, state, counts: () => ({ rectCalls, redrawCalls }) };
}

test('a 25-event minimap drag queues one frame and one repaint', () => {
    const { api, state, counts } = setup();
    api.minimapPointer({ clientX: 5, clientY: 5 }); // pointerdown stays synchronous
    assert.equal(frames.length, 0, 'pointerdown does not queue a frame');
    assert.deepEqual(counts(), { rectCalls: 1, redrawCalls: 1 }, 'pointerdown repaints once');
    for (let i = 0; i < 25; i += 1) {
        api.scheduleMinimapDrag({ clientX: 100 + i * 2, clientY: 100 + i * 3 });
    }
    assert.equal(frames.length, 1, 'one rAF for the whole drag burst');
    assert.deepEqual(counts(), { rectCalls: 1, redrawCalls: 1 }, 'no layout reads or repaints inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.deepEqual(counts(), { rectCalls: 2, redrawCalls: 2 }, 'one repaint after the frame');
    assert.equal(state.view.panX, 274, 'final x target preserved');
    assert.equal(state.view.panY, 66, 'final y target preserved');
});

test('a fresh minimap drag burst schedules a new frame after the first is flushed', () => {
    const { api, state, counts } = setup();
    api.scheduleMinimapDrag({ clientX: 20, clientY: 30 });
    assert.equal(frames.length, 1);
    api.scheduleMinimapDrag({ clientX: 40, clientY: 60 });
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.deepEqual(counts(), { rectCalls: 0, redrawCalls: 0 }, 'no work before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(state.view.panX, 490, 'last event of the first burst wins');
    assert.equal(state.view.panY, 290, 'last event of the first burst wins');
    assert.equal(frames.length, 0);
    api.scheduleMinimapDrag({ clientX: 60, clientY: 90 });
    assert.equal(frames.length, 1, 'new burst queues a fresh frame');
    assert.equal(flushFrames(), 1);
    assert.equal(state.view.panX, 450, 'last event of the second burst wins');
    assert.equal(state.view.panY, 230, 'last event of the second burst wins');
});

test('both minimap drag wiring sites delegate pointermove to the coalescing helper', () => {
    for (const file of ['../../src/js/whiteboard/lifecycle.js', '../../src/js/whiteboard/open-close.js']) {
        const source = readFileSync(new URL(file, import.meta.url), 'utf8');
        assert.match(source, /var onMove = function \(me\) \{ scheduleMinimapDrag\(me\); \};/,
            `${file} coalesces minimap pointermove`);
        assert.match(source, /function scheduleMinimapDrag\(\.\.\.a\) \{ return ctx\.scheduleMinimapDrag\(\.\.\.a\); \}/,
            `${file} delegates to ctx.scheduleMinimapDrag`);
    }
});
