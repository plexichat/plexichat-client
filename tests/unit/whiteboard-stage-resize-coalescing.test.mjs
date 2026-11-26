// Regression: the whiteboard stage ResizeObserver callback must coalesce its
// layout-reading, canvas-writing burst into one animation frame.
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
function flushFrames() {
  const pending = frames;
  frames = [];
  for (const f of pending) f.cb();
  return pending.length;
}

const { createStageResizeCoalescer } = await import('../../src/js/whiteboard/stage-resize-coalescer.js');

test('a 25-notification resize burst queues one frame and one apply', () => {
  frames = [];
  let applies = 0;
  const schedule = createStageResizeCoalescer(() => { applies += 1; });
  for (let i = 0; i < 25; i += 1) schedule();
  assert.equal(frames.length, 1, 'one rAF for the whole burst');
  assert.equal(applies, 0, 'no layout work inside the burst');
  assert.equal(flushFrames(), 1, 'one frame was pending');
  assert.equal(applies, 1, 'exactly one apply after the frame');
});

test('a fresh burst schedules a new frame; cancel drops a pending frame', () => {
  frames = [];
  let applies = 0;
  const schedule = createStageResizeCoalescer(() => { applies += 1; });
  schedule();
  schedule();
  assert.equal(frames.length, 1);
  assert.equal(flushFrames(), 1);
  assert.equal(applies, 1);
  schedule();
  assert.equal(frames.length, 1, 'new burst queues a fresh frame');
  schedule.cancel();
  assert.equal(frames.length, 0, 'cancelled frame is gone');
  assert.equal(flushFrames(), 0);
  assert.equal(applies, 1, 'cancelled burst never applies');
});

test('draw.js routes the stage ResizeObserver through the coalescer', () => {
  const source = readFileSync(new URL('../../src/js/whiteboard/draw.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ createStageResizeCoalescer \} from "\.\/stage-resize-coalescer\.js";/);
  assert.match(source, /var scheduleStageResize = createStageResizeCoalescer\(function \(\) \{/);
  assert.match(source, /state\.stageResizeObserver = new ResizeObserver\(function \(\) \{ scheduleStageResize\(\); \}\);/);
  assert.match(source, /state\._cancelStageResize = scheduleStageResize\.cancel;/);
  assert.match(source, /if \(state\._cancelStageResize\) \{\n      state\._cancelStageResize\(\);/);
});
