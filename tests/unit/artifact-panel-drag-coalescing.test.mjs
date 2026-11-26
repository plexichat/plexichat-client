// Regression: dragging a floating Artifact Panel must coalesce its
// layout-reading, DOM-writing mousemove work into a single animation frame.
// Scalar / attribute assertions only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;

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

const { ArtifactPanel } = await import('../../src/js/artifact-panel.js');
const record = ArtifactPanel.createPanel({ modalId: 'perf-drag-panel', title: 'Perf' });
const panel = record.element;
const handle = panel.querySelector('.artifact-panel-drag-handle');
assert.ok(handle, 'drag handle present');

// Count forced-layout reads performed by the drag path: one offsetWidth +
// one offsetHeight per layout pass.
let layoutReads = 0;
Object.defineProperty(panel, 'offsetWidth', { configurable: true, get() { layoutReads += 1; return 400; } });
Object.defineProperty(panel, 'offsetHeight', { configurable: true, get() { layoutReads += 1; return 300; } });
Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1200 });
Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 800 });
panel.getBoundingClientRect = () => ({ left: 10, top: 20, right: 410, bottom: 320, width: 400, height: 300 });

function mouse(type, clientX, clientY, target) {
    const e = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clientX', { value: clientX });
    Object.defineProperty(e, 'clientY', { value: clientY });
    Object.defineProperty(e, 'button', { value: 0 });
    (target || document).dispatchEvent(e);
}

test('a 25-event panel drag schedules one frame and one layout pass', () => {
    flushFrames();
    frames = [];
    layoutReads = 0;
    mouse('mousedown', 100, 100, handle);
    assert.equal(layoutReads, 0, 'mousedown uses getBoundingClientRect once, not offsetWidth');
    assert.equal(frames.length, 0, 'mousedown does not queue a frame');
    for (let i = 0; i < 25; i += 1) {
        mouse('mousemove', 100 + i * 4, 100 + i * 3);
    }
    assert.equal(frames.length, 1, 'one rAF for the whole drag burst');
    assert.equal(layoutReads, 0, 'no layout read inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(layoutReads, 2, 'exactly one layout pass (offsetWidth + offsetHeight)');
    assert.equal(panel.style.left, '106px', 'final left position preserved');
    assert.equal(panel.style.top, '92px', 'final top position preserved');
    mouse('mouseup', 0, 0);
});

test('a later drag burst schedules a fresh frame after the first is flushed', () => {
    flushFrames();
    frames = [];
    layoutReads = 0;
    mouse('mousedown', 100, 100, handle);
    mouse('mousemove', 120, 110);
    assert.equal(frames.length, 1);
    mouse('mousemove', 140, 120);
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(layoutReads, 2, 'one layout pass for the frame');
    assert.equal(frames.length, 0);
    mouse('mousemove', 160, 130);
    assert.equal(frames.length, 1, 'a new burst schedules a fresh frame');
    assert.equal(layoutReads, 2, 'no layout read before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(layoutReads, 4, 'second burst produces a second layout pass');
    mouse('mouseup', 0, 0);
});

test('mouseup ends the drag so later moves schedule no work', () => {
    flushFrames();
    frames = [];
    layoutReads = 0;
    mouse('mousedown', 100, 100, handle);
    mouse('mouseup', 0, 0);
    for (let i = 0; i < 10; i += 1) {
        mouse('mousemove', 100 + i, 100 + i);
    }
    assert.equal(frames.length, 0, 'no frames after drag ends');
    assert.equal(layoutReads, 0, 'no layout reads after drag ends');
    flushFrames();
});
