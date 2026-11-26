// Regression: dragging the whiteboard fallback modal must coalesce its
// DOM-writing mousemove work into a single animation frame.
// Scalar / attribute assertions only (no happy-dom DOM deep-diff).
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

const { createLifecycle } = await import('../../src/js/whiteboard/lifecycle.js');

function setup(offsetLeft = 0, offsetTop = 0) {
    // Settle any drag left active by an earlier test's document listener.
    document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
    document.body.innerHTML = '';
    frames = [];
    delete window.ArtifactPanel; // force the fallback-modal path of ensureModal
    const state = { artifact: { title: 'x' } };
    const ctx = {
        MODAL_ID: 'perf-wb-modal',
        state,
        PHOSPHOR_ICON: () => '',
        TOOLS: [],
        escapeHtmlText: (s) => String(s),
        closeWhiteboard: () => {},
        $: (id) => document.getElementById(id),
    };
    const api = createLifecycle(ctx);
    api.ensureModal({});
    const modal = document.getElementById('perf-wb-modal');
    const header = document.getElementById('perf-wb-modal-header');
    assert.ok(modal, 'fallback modal was created');
    assert.ok(header, 'fallback modal header was created');
    Object.defineProperty(modal, 'offsetLeft', { configurable: true, value: offsetLeft });
    Object.defineProperty(modal, 'offsetTop', { configurable: true, value: offsetTop });
    // Isolate drag writes from the modal's initial centering styles.
    modal.style.left = '';
    modal.style.top = '';
    modal.style.transform = '';
    return { modal, header };
}

function mouse(type, clientX, clientY, target) {
    (target || document).dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX, clientY,
    }));
}

test('a 25-event whiteboard fallback drag queues one frame and one style pass', () => {
    const { modal, header } = setup(10, 20);
    mouse('mousedown', 100, 100, header);
    assert.equal(frames.length, 0, 'mousedown does not queue a frame');
    assert.equal(modal.style.left, '', 'mousedown writes no inline style');
    for (let i = 0; i < 25; i += 1) {
        mouse('mousemove', 100 + i * 4, 100 + i * 3);
    }
    assert.equal(frames.length, 1, 'one rAF for the whole drag burst');
    assert.equal(modal.style.left, '', 'no style write inside the burst');
    assert.equal(modal.style.top, '', 'no top write inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(modal.style.left, '106px', 'final left position preserved');
    assert.equal(modal.style.top, '92px', 'final top position preserved');
    assert.equal(modal.style.transform, 'none', 'transform cleared once');
    mouse('mouseup', 0, 0);
});

test('a fresh whiteboard drag burst schedules a new frame after the first is flushed', () => {
    const { modal, header } = setup();
    mouse('mousedown', 50, 50, header);
    mouse('mousemove', 60, 55);
    assert.equal(frames.length, 1);
    mouse('mousemove', 70, 60);
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(modal.style.left, '20px');
    assert.equal(modal.style.top, '10px');
    assert.equal(frames.length, 0);
    mouse('mousemove', 80, 65);
    assert.equal(frames.length, 1, 'new burst queues a fresh frame');
    assert.equal(modal.style.left, '20px', 'no style write before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(modal.style.left, '30px');
    assert.equal(modal.style.top, '15px');
    mouse('mouseup', 0, 0);
});

test('whiteboard mouseup ends the drag and drops a pending frame', () => {
    const { modal, header } = setup();
    mouse('mousedown', 10, 10, header);
    mouse('mousemove', 30, 30);
    assert.equal(frames.length, 1);
    mouse('mouseup', 0, 0);
    assert.equal(frames.length, 0, 'pending frame cancelled on mouseup');
    assert.equal(flushFrames(), 0);
    for (let i = 0; i < 10; i += 1) mouse('mousemove', 40 + i, 40 + i);
    assert.equal(frames.length, 0, 'no frames after the drag ends');
    assert.equal(modal.style.left, '', 'no style writes after the drag ends');
});
