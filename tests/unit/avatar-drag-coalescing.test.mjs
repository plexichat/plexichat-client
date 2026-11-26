// Regression: dragging the avatar preview image must coalesce its DOM-writing
// mousemove/touchmove work into a single animation frame.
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

globalThis.FileReader = class {
    readAsDataURL() { this.onload({ target: { result: 'data:image/png;base64,AAA' } }); }
};

const { showAvatarPreviewModal } = await import('../../src/js/settings/profile/index.js');

function setup() {
    document.body.innerHTML = '';
    document.onmousemove = null;
    document.onmouseup = null;
    frames = [];
    showAvatarPreviewModal({ size: 10, type: 'image/png' });
    const img = document.getElementById('avatar-preview-img');
    const result = document.getElementById('avatar-result-preview');
    const container = document.getElementById('avatar-crop-container');
    assert.ok(img, 'preview image present');
    assert.ok(result, 'result preview present');
    assert.ok(container, 'crop container present');
    return { img, result, container };
}

function mouse(type, clientX, clientY, target) {
    (target || document).dispatchEvent(new window.MouseEvent(type, {
        bubbles: true, cancelable: true, button: 0, clientX, clientY,
    }));
}

function snapshot(h) {
    return {
        transform: h.img.style.transform,
        origin: h.img.style.transformOrigin,
        size: h.result.style.backgroundSize,
        pos: h.result.style.backgroundPosition,
    };
}

test('a 25-event avatar drag queues one frame and defers every style write', () => {
    const h = setup();
    assert.deepEqual(snapshot(h), {
        transform: 'scale(1)', origin: '50% 50%', size: '100%', pos: '50% 50%',
    });
    mouse('mousedown', 100, 100, h.container);
    assert.equal(frames.length, 0, 'mousedown does not queue a frame');
    assert.equal(h.container.style.cursor, 'grabbing');
    for (let i = 1; i <= 25; i += 1) {
        mouse('mousemove', 100 + i * 4, 100 + i * 3);
    }
    assert.equal(frames.length, 1, 'one rAF for the whole drag burst');
    assert.deepEqual(snapshot(h), {
        transform: 'scale(1)', origin: '50% 50%', size: '100%', pos: '50% 50%',
    }, 'no inline style write inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(h.img.style.transformOrigin, '0% 12.5%', 'final x/y preserved');
    assert.equal(h.result.style.backgroundPosition, '0% 12.5%', 'final background position preserved');
    assert.equal(h.img.style.transform, 'scale(1)');
    assert.equal(h.result.style.backgroundSize, '100%');
    mouse('mouseup', 0, 0);
    assert.equal(h.container.style.cursor, 'move');
});

test('a later drag burst schedules a fresh frame after the first is flushed', () => {
    const h = setup();
    mouse('mousedown', 50, 50, h.container);
    mouse('mousemove', 60, 55);
    assert.equal(frames.length, 1);
    mouse('mousemove', 70, 60);
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.equal(h.img.style.transformOrigin, '50% 50%', 'no write before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(h.img.style.transformOrigin, '40% 45%');
    assert.equal(frames.length, 0);
    mouse('mousemove', 80, 65);
    assert.equal(frames.length, 1, 'new burst queues a fresh frame');
    assert.equal(h.img.style.transformOrigin, '40% 45%', 'no write before the frame');
    assert.equal(flushFrames(), 1);
    assert.equal(h.img.style.transformOrigin, '35% 42.5%');
    mouse('mouseup', 0, 0);
});

test('mouseup cancels a pending frame, paints the final position, and stops later work', () => {
    const h = setup();
    mouse('mousedown', 10, 10, h.container);
    mouse('mousemove', 30, 30);
    assert.equal(frames.length, 1);
    assert.equal(h.img.style.transformOrigin, '50% 50%', 'no write before the frame');
    mouse('mouseup', 0, 0);
    assert.equal(frames.length, 0, 'pending frame cancelled on mouseup');
    assert.equal(h.img.style.transformOrigin, '40% 40%', 'final position painted once on mouseup');
    assert.equal(flushFrames(), 0);
    for (let i = 0; i < 10; i += 1) mouse('mousemove', 40 + i, 40 + i);
    assert.equal(frames.length, 0, 'no frames after the drag ends');
    assert.equal(h.img.style.transformOrigin, '40% 40%', 'no style writes after the drag ends');
});
