// Regression: ruler pointer-drag and resize bursts must coalesce the full
// tick-scale DOM rebuild into a single animation frame. Scalar/attribute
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

// Count full tick-scale rebuilds (the expensive DOM work inside refresh()).
let rebuilds = 0;
const originalReplaceChild = window.Element.prototype.replaceChild;
window.Element.prototype.replaceChild = function (...args) {
    rebuilds += 1;
    return originalReplaceChild.apply(this, args);
};

const { createRuler } = await import('../../src/js/plexiscribe/ruler.js');

// Every ruler created by a test owns a window resize listener; tear earlier
// instances down before building the next one so bursts do not cross-talk.
const created = [];
function setup() {
    for (const api of created.splice(0)) api.destroy();
    document.body.innerHTML = '';
    const ruler = document.createElement('div');
    ruler.id = 'plexiscribe-modal-ruler';
    document.body.appendChild(ruler);
    const state = { pageSize: 'A4', orientation: 'portrait', margins: 20 };
    const calls = [];
    const api = createRuler({
        state,
        MODAL_ID: 'plexiscribe-modal',
        onMarginsChange: (mm) => { calls.push(mm); state.margins = mm; },
    });
    assert.equal(api.wire(), true);
    created.push(api);
    rebuilds = 0;
    frames = [];
    return { state, calls, api, ruler };
}

function pointerEvent(type, clientX) {
    const e = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clientX', { value: clientX });
    return e;
}

function drag(ruler, xs) {
    const left = ruler.querySelector('.plexiscribe-margin-left');
    left.dispatchEvent(pointerEvent('pointerdown', 100));
    for (const x of xs) document.dispatchEvent(pointerEvent('pointermove', x));
    document.dispatchEvent(pointerEvent('pointerup', 0));
}

test('a 25-event pointer-drag burst schedules one frame and one rebuild', () => {
    const { ruler, calls } = setup();
    drag(ruler, Array.from({ length: 25 }, (_, i) => 100 + i));
    assert.equal(calls.length, 25, 'every pointermove still updates the margin value');
    assert.equal(frames.length, 1, 'one rAF for the whole drag burst');
    assert.equal(rebuilds, 0, 'no tick-scale DOM rebuild inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(rebuilds, 1, 'exactly one rebuild after the frame');
});

test('a later drag burst schedules a fresh frame after the first is flushed', () => {
    const { ruler } = setup();
    drag(ruler, [100, 110, 120]);
    assert.equal(frames.length, 1);
    assert.equal(flushFrames(), 1);
    assert.equal(rebuilds, 1);
    assert.equal(frames.length, 0);

    drag(ruler, [100, 130, 140]);
    assert.equal(frames.length, 1, 'second burst schedules a new frame');
    assert.equal(rebuilds, 1, 'no rebuild before the frame is flushed');
    assert.equal(flushFrames(), 1);
    assert.equal(rebuilds, 2, 'second burst produces a second rebuild');
});

test('a resize burst coalesces into one rebuild per frame', () => {
    const { api } = setup();
    for (let i = 0; i < 20; i += 1) window.dispatchEvent(new window.Event('resize'));
    assert.equal(frames.length, 1, 'one rAF for the resize burst');
    assert.equal(rebuilds, 0, 'no rebuild inside the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(rebuilds, 1, 'exactly one rebuild after the frame');
    api.destroy();
});

test('keyboard margin changes still refresh synchronously', () => {
    const { ruler } = setup();
    const left = ruler.querySelector('.plexiscribe-margin-left');
    left.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'ArrowRight', bubbles: true, cancelable: true,
    }));
    assert.equal(rebuilds, 1, 'keyboard path refreshes immediately');
    assert.equal(frames.length, 0, 'keyboard path does not queue a frame');
});

test('destroy cancels a pending coalesced frame', () => {
    const { api } = setup();
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(frames.length, 1);
    api.destroy();
    assert.equal(frames.length, 0, 'pending frame removed on destroy');
    assert.equal(rebuilds, 0, 'no rebuild after destroy');
});
