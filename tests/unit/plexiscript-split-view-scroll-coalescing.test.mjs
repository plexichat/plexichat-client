// Perf regression: split-view scroll mirroring reads both panes' layout and
// writes the target scrollTop on every scroll event. A burst must collapse to
// one animation-frame mirror call. Scalar counter assertions only (no DOM).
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

const { createScrollSyncCoalescer } = await import('../../src/js/plexiscript/scroll-sync-coalescer.js');

test('a 30-event split-view scroll burst schedules one mirror call', () => {
  const calls = [];
  const schedule = createScrollSyncCoalescer((...args) => { calls.push(args); }, raf);
  for (let i = 0; i < 30; i += 1) schedule('pane-1', 'target' + i, 'source' + i);
  assert.equal(frames.length, 1, 'one rAF for the whole burst');
  assert.equal(calls.length, 0, 'no layout reads / scrollTop writes inside the burst');
  assert.equal(flushFrames(), 1, 'one frame was pending');
  assert.equal(calls.length, 1, 'exactly one mirror after the frame');
  assert.deepEqual(calls[0], ['pane-1', 'target29', 'source29'], 'latest args win');
});

test('a later burst queues a fresh frame and cancel drops a pending mirror', () => {
  const calls = [];
  const schedule = createScrollSyncCoalescer((...args) => { calls.push(args); }, raf);
  schedule('a', 't', 's');
  schedule('a', 't', 's');
  assert.equal(frames.length, 1, 'still one frame within the burst');
  assert.equal(flushFrames(), 1);
  assert.equal(calls.length, 1);
  schedule('b', 't', 's');
  assert.equal(frames.length, 1, 'new burst queues a fresh frame');
  schedule.cancel();
  assert.equal(flushFrames(), 1, 'queued callback runs but is inert');
  assert.equal(calls.length, 1, 'cancel dropped the pending mirror');
});

test('committed split-view source wires both scroll listeners to the coalescer', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript/split-view-ui.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ createScrollSyncCoalescer \} from '\.\/scroll-sync-coalescer\.js';/,
    'coalescer is imported');
  assert.match(src, /var scheduleMirror = createScrollSyncCoalescer\(mirror\);/,
    'coalescer is constructed');
  assert.match(src, /var onA = function \(\) \{ scheduleMirror\('pane-1', b, a\); \};/,
    'primary pane scroll uses the coalesced handler');
  assert.match(src, /var onB = function \(\) \{ scheduleMirror\(model\.panes\[1\]\.id, a, b\); \};/,
    'secondary pane scroll uses the coalesced handler');
  assert.match(src, /scheduleMirror\.cancel\(\);/,
    'detach cancels a pending mirror');
  assert.doesNotMatch(src, /var onA = function \(\) \{ mirror\('pane-1', b, a\); \};/,
    'no unthrottled primary-pane mirror on scroll');
  assert.doesNotMatch(src, /var onB = function \(\) \{ mirror\(model\.panes\[1\]\.id, a, b\); \};/,
    'no unthrottled secondary-pane mirror on scroll');
});
