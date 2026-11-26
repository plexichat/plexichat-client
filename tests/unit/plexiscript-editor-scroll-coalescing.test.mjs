// Perf regression: the PlexiScript editor's scroll listeners rewrite the status
// bar and rebuild the minimap viewport (layout reads + DOM writes). A burst of
// scroll events must coalesce into one animation-frame refresh.
// Scalar counter assertions only (no happy-dom DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let frames = [];
let nextHandle = 1;
const raf = (cb) => {
  const handle = nextHandle++;
  frames.push({ handle, cb });
  return handle;
};
function flushFrames() {
  const pending = frames;
  frames = [];
  for (const f of pending) f.cb();
  return pending.length;
}

const { createScrollRefresher } = await import('../../src/js/plexiscript/scroll-refresh.js');

test('a 25-event editor scroll burst schedules one refresh', () => {
  let refreshes = 0;
  const schedule = createScrollRefresher(() => { refreshes += 1; }, raf);
  for (let i = 0; i < 25; i += 1) schedule();
  assert.equal(frames.length, 1, 'one rAF for the whole burst');
  assert.equal(refreshes, 0, 'no status/minimap work inside the burst');
  assert.equal(flushFrames(), 1, 'one frame was pending');
  assert.equal(refreshes, 1, 'exactly one refresh after the frame');
});

test('a later scroll burst schedules a fresh frame after the first is flushed', () => {
  let refreshes = 0;
  const schedule = createScrollRefresher(() => { refreshes += 1; }, raf);
  schedule();
  schedule();
  assert.equal(frames.length, 1, 'still one frame within the burst');
  assert.equal(flushFrames(), 1);
  assert.equal(refreshes, 1);
  assert.equal(frames.length, 0);
  schedule();
  assert.equal(frames.length, 1, 'a new burst queues a fresh frame');
  assert.equal(flushFrames(), 1);
  assert.equal(refreshes, 2, 'second burst produces a second refresh');
});

test('committed editor source wires both scroll listeners to the coalescer', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript.js', import.meta.url), 'utf8');
  assert.match(src, /createScrollRefresher\(function \(\) \{/, 'coalescer is constructed');
  assert.match(src, /view\.dom\.addEventListener\("scroll", scheduleEditorScrollRefresh\)/,
    'editor DOM scroll uses the coalesced handler');
  assert.match(src, /view\.scrollDOM\.addEventListener\("scroll", scheduleEditorScrollRefresh\)/,
    'scrollDOM scroll uses the coalesced handler');
  assert.doesNotMatch(src, /view\.dom\.addEventListener\("scroll", updateCursorPosition\)/,
    'no unthrottled status-bar refresh on scroll');
  assert.doesNotMatch(src, /view\.scrollDOM\.addEventListener\("scroll", updateMinimapViewport\)/,
    'no unthrottled minimap viewport refresh on scroll');
});
