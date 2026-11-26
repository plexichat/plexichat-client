// Regression: the PlexiScript minimap drag must coalesce its layout-reading,
// DOM-writing mousemove work into a single animation frame. Scalar / attribute
// assertions only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

// Deterministic rAF/cAF stubs: capture callbacks instead of painting.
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
window.requestAnimationFrame = globalThis.requestAnimationFrame;
window.cancelAnimationFrame = globalThis.cancelAnimationFrame;
function flushFrames() {
    const pending = frames;
    frames = [];
    for (const f of pending) f.cb();
    return pending.length;
}

const { createMinimap } = await import('../../src/js/plexiscript/minimap.js');

// Inject lazy editor delegates so the test exercises the real drag handler
// without needing a CodeMirror view.
const view = { scrollDOM: { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 } };
let contentCalls = 0;
const content = 'line1\nline2\nline3\nline4\nline5\nline6\nline7\nline8';
const el = document.createElement('div');
document.body.appendChild(el);
const state = { minimapEl: el, showMinimap: true };
const api = createMinimap({
    MODAL_ID: 'x',
    state,
    getView: () => view,
    getContent: () => { contentCalls += 1; return content; },
});
api.wireMinimapInteraction();

// Give the minimap measurable geometry and a viewport/code child so the full
// updateMinimapViewport path runs.
const code = document.createElement('pre');
code.className = 'plexiscript-minimap-code';
Object.defineProperty(code, 'scrollHeight', { get: () => 500 });
el.appendChild(code);
const vp = document.createElement('div');
vp.className = 'plexiscript-minimap-viewport';
el.appendChild(vp);

// Count layout reads performed by scrollFromEvent (one getBoundingClientRect
// per call) and content reads (one in scrollFromEvent, one in the viewport
// refresh).
let rectCalls = 0;
el.getBoundingClientRect = () => {
    rectCalls += 1;
    return { top: 0, height: 500, left: 0, width: 200 };
};

function mouse(type, clientY) {
    const e = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clientY', { value: clientY });
    return e;
}

test('a 25-event minimap drag schedules one frame and one layout pass', () => {
    flushFrames();
    frames = [];
    rectCalls = 0;
    contentCalls = 0;
    el.dispatchEvent(mouse('mousedown', 100));
    assert.equal(rectCalls, 1, 'one-off mousedown still scrolls synchronously');
    assert.equal(frames.length, 0, 'mousedown does not queue a frame');
    rectCalls = 0;
    contentCalls = 0;
    for (let i = 0; i < 25; i += 1) {
        document.dispatchEvent(mouse('mousemove', 100 + i * 12));
    }
    assert.equal(frames.length, 1, 'one rAF for the whole drag burst');
    assert.equal(rectCalls, 0, 'no layout read inside the burst');
    assert.equal(contentCalls, 0, 'no content read inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(rectCalls, 1, 'exactly one layout read after the frame');
    assert.equal(contentCalls, 2, 'exactly one scrollFromEvent after the frame');
    assert.equal(view.scrollDOM.scrollTop, 650, 'final scroll position preserved');
    document.dispatchEvent(mouse('mouseup', 0));
});

test('a later drag burst schedules a fresh frame after the first is flushed', () => {
    flushFrames();
    frames = [];
    rectCalls = 0;
    contentCalls = 0;
    el.dispatchEvent(mouse('mousedown', 100));
    rectCalls = 0;
    contentCalls = 0;
    document.dispatchEvent(mouse('mousemove', 120));
    assert.equal(frames.length, 1);
    document.dispatchEvent(mouse('mousemove', 140));
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(rectCalls, 1);
    assert.equal(frames.length, 0);
    document.dispatchEvent(mouse('mousemove', 160));
    assert.equal(frames.length, 1, 'a new burst schedules a fresh frame');
    assert.equal(rectCalls, 1, 'no layout read before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(rectCalls, 2, 'second burst produces a second layout pass');
    document.dispatchEvent(mouse('mouseup', 0));
});

test('mouseup ends the drag so later moves schedule no work', () => {
    flushFrames();
    frames = [];
    rectCalls = 0;
    el.dispatchEvent(mouse('mousedown', 100));
    document.dispatchEvent(mouse('mouseup', 0));
    rectCalls = 0;
    for (let i = 0; i < 10; i += 1) {
        document.dispatchEvent(mouse('mousemove', 100 + i));
    }
    assert.equal(frames.length, 0, 'no frames after drag ends');
    assert.equal(rectCalls, 0, 'no layout reads after drag ends');
    flushFrames();
});
