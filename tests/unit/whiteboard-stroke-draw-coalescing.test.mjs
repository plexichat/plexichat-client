// Regression: the whiteboard canvas pointermove (freehand stroke / drag) must
// coalesce its layout-reading, canvas-writing burst into one animation frame.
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

const { createDraw } = await import('../../src/js/whiteboard/draw.js');

function setup() {
    frames = [];
    let rectCalls = 0;
    let strokeCalls = 0;
    let cursorCalls = 0;
    const canvas2d = {
        strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '',
        setTransform() {}, beginPath() {}, moveTo() {}, lineTo() {},
        stroke() { strokeCalls += 1; },
    };
    const canvas = {
        width: 800,
        height: 600,
        getBoundingClientRect() {
            rectCalls += 1;
            return { left: 10, top: 20, width: 800, height: 600 };
        },
    };
    const state = {
        canvas, ctx: canvas2d,
        view: { zoom: 1, panX: 0, panY: 0 },
        color: '#e6e6e6', lineWidth: 3,
        drawing: true,
        currentStroke: {
            points: [{ x: 100, y: 100 }],
            color: '#e6e6e6', width: 3, actor_id: 'u',
        },
        strokes: [], undoStack: [], redoStack: [],
        panning: false, marquee: null, drag: null, connectorDraft: null,
        closed: false, readOnly: false, dirty: false,
    };
    const ctx = {
        MODAL_ID: 'wb', state,
        $: () => null,
        currentUserId: () => 'u',
        replayStrokes: () => {}, renderCursors: () => {}, scheduleMinimap: () => {},
        sendCursor: () => { cursorCalls += 1; },
        drawMarquee: () => {}, applyDrag: () => {}, endDrag: () => {},
        drawFrameDraft: () => {}, drawConnectorDraft: () => {},
        finishFrameDraft: () => {}, finishConnectorDraft: () => {},
        updateUndoButtons: () => {}, serializeCanvas: () => '',
        broadcastOp: () => {}, nextTemplateId: () => '',
        toggleMultiSelect: () => {}, hitTest: () => null,
        selectObject: () => {}, clearSelection: () => {}, beginDrag: () => {},
        connectorEndpoint: () => null, assignFrameChildren: () => {},
        addNoteAt: () => {}, openNotePopup: () => {},
        applySnapshotDataUrl: () => {},
    };
    const api = createDraw(ctx);
    return { api, state, counts: () => ({ rectCalls, strokeCalls, cursorCalls }) };
}

test('a 25-move stroke burst queues one frame and one layout read', () => {
    const { api, state, counts } = setup();
    for (let i = 0; i < 25; i += 1) {
        api.scheduleStrokeMove({ clientX: 100 + i, clientY: 100 + i });
    }
    assert.equal(frames.length, 1, 'one rAF for the whole move burst');
    const before = counts();
    assert.equal(before.rectCalls, 0, 'no layout read inside the burst');
    assert.equal(before.strokeCalls, 0, 'no canvas write inside the burst');
    assert.equal(state.currentStroke.points.length, 1, 'no point appended inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    const after = counts();
    assert.equal(after.rectCalls, 1, 'exactly one layout read after the frame');
    assert.equal(after.strokeCalls, 1, 'exactly one canvas segment after the frame');
    assert.equal(after.cursorCalls, 1, 'one cursor send after the frame');
    assert.equal(state.currentStroke.points.length, 2, 'only the latest pointer position is applied');
    assert.equal(state.currentStroke.points[1].x, 114, 'newest event wins (world x = 124 - rect.left 10)');
});

test('a fresh burst schedules a new frame; pointerup drops a pending move', () => {
    const { api, state, counts } = setup();
    api.scheduleStrokeMove({ clientX: 200, clientY: 200 });
    assert.equal(flushFrames(), 1);
    assert.equal(counts().rectCalls, 1);
    assert.equal(state.currentStroke.points.length, 2);
    api.scheduleStrokeMove({ clientX: 300, clientY: 300 });
    api.scheduleStrokeMove({ clientX: 400, clientY: 400 });
    assert.equal(frames.length, 1, 'a new burst queues a fresh frame');
    api.endStroke();
    assert.equal(frames.length, 0, 'pending frame dropped on pointerup');
    assert.equal(flushFrames(), 0);
    assert.equal(counts().rectCalls, 1, 'dropped burst never reads layout');
    assert.equal(state.currentStroke, null, 'stroke finalized exactly once');
});

test('both whiteboard wire-ups route pointermove through the coalescer', () => {
    const lifecycle = readFileSync(new URL('../../src/js/whiteboard/lifecycle.js', import.meta.url), 'utf8');
    const openClose = readFileSync(new URL('../../src/js/whiteboard/open-close.js', import.meta.url), 'utf8');
    assert.match(lifecycle, /function scheduleStrokeMove\(\.\.\.a\) \{ return ctx\.scheduleStrokeMove\(\.\.\.a\); \}/);
    assert.match(lifecycle, /canvas\.addEventListener\("pointermove", scheduleStrokeMove\);/);
    assert.match(openClose, /function scheduleStrokeMove\(\.\.\.a\) \{ return ctx\.scheduleStrokeMove\(\.\.\.a\); \}/);
    assert.match(openClose, /state\.canvas\.addEventListener\("pointermove", scheduleStrokeMove\);/);
});
