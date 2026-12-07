// Perf regression for the local PlexiSum grid's fill-handle scroll handler.
// BEFORE: local-viewer.js called `api.positionFillHandle()` on every `scroll`
// event, and that helper reads layout twice (getBoundingClientRect on the
// selected cell and on the grid wrapper) -- a forced layout flush per event.
// AFTER: installRender registers a coalesced listener, so a whole scroll burst
// performs exactly one positionFillHandle() run (two rect reads) on the next
// animation frame. Scalar counters only: no DOM deep-diff, no timing asserts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const queued = [];
globalThis.requestAnimationFrame = (cb) => { queued.push(cb); return queued.length; };
globalThis.cancelAnimationFrame = (id) => { if (id > 0 && id <= queued.length) queued[id - 1] = null; };

const { cellKey } = await import('../../src/js/suite/apps/plexisum/sheet-coords.js');
const { installRender, createFrameCoalescer } = await import(
  '../../src/js/suite/apps/plexisum/local-viewer/render.js'
);

function drain() {
  const cbs = queued.splice(0, queued.length).filter(Boolean);
  for (const cb of cbs) cb();
  return cbs.length;
}

function harness() {
  const gridWrap = document.createElement('div');
  let rectReads = 0;
  const td = { getBoundingClientRect() { rectReads += 1; return { right: 120, bottom: 80 }; } };
  gridWrap.getBoundingClientRect = () => { rectReads += 1; return { left: 10, top: 20 }; };
  const api = {};
  const live = { selectedKeys: new Set(), fillTargetKeys: new Set(), fillHandle: { style: {} } };
  installRender({
    handle: {},
    state: {
      activeSheetId: '1', cells: new Map(), sheets: [],
      selected: { row: 0, column: 0 }, anchor: { row: 0, column: 0 }, dirty: false,
    },
    runtime: {},
    cellEls: new Map([[cellKey(0, 0), td]]),
    banner: {}, title: {}, address: {}, input: {}, sheetTabs: {}, gridWrap, api, live,
  });
  return { gridWrap, api, rectReads: () => rectReads, style: live.fillHandle.style };
}

test('a scroll burst does one layout read pair on the next frame', () => {
  queued.length = 0;
  const h = harness();
  for (let i = 0; i < 25; i += 1) h.gridWrap.dispatchEvent(new window.Event('scroll'));
  assert.equal(queued.length, 1, '25 scroll events queue exactly one frame');
  assert.equal(h.rectReads(), 0, 'no layout read before the frame runs');
  assert.equal(drain(), 1);
  assert.equal(h.rectReads(), 2, 'one positionFillHandle run = two rect reads');
  assert.equal(h.style.left, '103px');
  assert.equal(h.style.top, '53px');
});

test('a later burst schedules a fresh frame; direct calls stay synchronous', () => {
  queued.length = 0;
  const h = harness();
  h.api.positionFillHandle();
  assert.equal(h.rectReads(), 2, 'direct call is unchanged and synchronous');
  assert.equal(queued.length, 0, 'direct call does not queue a frame');
  for (let i = 0; i < 10; i += 1) h.gridWrap.dispatchEvent(new window.Event('scroll'));
  assert.equal(queued.length, 1, 'second burst queues one frame');
  drain();
  assert.equal(h.rectReads(), 4, 'the burst adds exactly one more read pair');
});

test('createFrameCoalescer cancel drops a queued frame', () => {
  queued.length = 0;
  let calls = 0;
  const c = createFrameCoalescer(() => { calls += 1; });
  assert.equal(c.pending, false);
  c.schedule();
  c.schedule();
  assert.equal(queued.length, 1);
  assert.equal(c.pending, true);
  c.cancel();
  assert.equal(c.pending, false);
  assert.equal(drain(), 0, 'the cancelled callback is removed from the queue');
  assert.equal(calls, 0, 'cancelled frame never runs the measurement');
});
