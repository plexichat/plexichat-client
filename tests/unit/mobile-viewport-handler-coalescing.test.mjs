// Perf regression: visualViewport resize/scroll handlers must coalesce their
// layout reads and DOM writes into one animation frame. Scalar counters only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const listeners = new Map();
const visualViewport = {
    height: 100,
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener() {},
};
let scrollToCount = 0;
globalThis.window = {
    visualViewport,
    innerHeight: 500,
    addEventListener() {},
    matchMedia() { return { matches: false }; },
    scrollTo() { scrollToCount += 1; },
};
globalThis.document = {
    addEventListener() {},
    getElementById() { return null; },
    body: { dataset: {} },
};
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

await import('../../src/js/mobile.js');
const mgr = window.MobileManager;
mgr.isMobile = true;
let applyCalls = 0;
let resetCalls = 0;
mgr._applyKeyboardAdjustments = () => { applyCalls += 1; };
mgr._resetKeyboardAdjustments = () => { resetCalls += 1; };
mgr.setupKeyboardHandling();
const onResize = listeners.get('resize');
const onScroll = listeners.get('scroll');

test('a 25-event visualViewport resize burst queues one frame and no DOM writes', () => {
    assert.equal(typeof onResize, 'function', 'resize handler installed');
    frames = [];
    applyCalls = 0;
    resetCalls = 0;
    visualViewport.height = 100;
    for (let i = 0; i < 25; i += 1) onResize();
    assert.equal(frames.length, 1, '25 resize events queue exactly one frame');
    assert.equal(applyCalls, 0, 'no keyboard layout write inside the burst');
    assert.equal(resetCalls, 0, 'no keyboard reset inside the burst');
    assert.equal(flushFrames(), 1, 'one frame was pending');
    assert.equal(applyCalls, 1, 'exactly one keyboard layout adjustment per burst');
});

test('a later resize burst schedules a fresh frame after the first is flushed', () => {
    frames = [];
    applyCalls = 0;
    onResize();
    onResize();
    assert.equal(frames.length, 1, 'still one frame within the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(applyCalls, 1, 'one layout adjustment for the frame');
    assert.equal(frames.length, 0);
    onResize();
    assert.equal(frames.length, 1, 'a new burst schedules a fresh frame');
    assert.equal(flushFrames(), 1);
    assert.equal(applyCalls, 2, 'second burst produces a second adjustment');
});

test('visualViewport scroll coalesces repeated scrollTo writes', () => {
    assert.equal(typeof onScroll, 'function', 'scroll handler installed');
    frames = [];
    scrollToCount = 0;
    mgr._keyboardVisible = true;
    for (let i = 0; i < 30; i += 1) onScroll();
    assert.equal(frames.length, 1, 'scroll burst queues exactly one frame');
    assert.equal(scrollToCount, 0, 'no scroll write inside the burst');
    assert.equal(flushFrames(), 1);
    assert.equal(scrollToCount, 1, 'one scroll write per burst');
});

test('committed source shows rAF coalescing for both viewport handlers', () => {
    const src = fs.readFileSync(new URL('../../src/js/mobile.js', import.meta.url), 'utf8');
    assert.match(src, /vv\.addEventListener\('resize', \(\) => \{/);
    assert.match(src, /resizeFrame = scheduleFrame\(\(\) => \{/);
    assert.match(src, /vv\.addEventListener\('scroll', \(\) => \{/);
    assert.match(src, /scrollFrame = scheduleFrame\(\(\) => \{/);
});
