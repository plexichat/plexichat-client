import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_PANES,
  initialSplitState,
  canAddPane,
  canClosePane,
  addPane,
  closePane,
  setActivePane,
  swapPanes,
  setPaneFile,
  paneById,
  activePane,
  setScrollSync,
  neighborPaneId,
  paneCount,
  paneFlex,
  scrollRatio,
  scrollTopFromRatio,
  syncScrollTop,
  shouldIgnoreScrollEvent,
} from '../../src/js/plexiscript/split-panes.js';

test('initial state has one active pane and permits adding another', () => {
  const s = initialSplitState('f1', 'app.js');
  assert.equal(s.panes.length, 1);
  assert.equal(s.activeId, 'pane-1');
  assert.equal(canAddPane(s), true);
  assert.equal(canClosePane(s), false);
  assert.equal(paneCount(s), 1);
});

test('addPane opens a second pane, makes it active, and refuses a third', () => {
  const s = addPane(initialSplitState('f1', 'app.js'), 'f2', 'utils.js');
  assert.equal(s.panes.length, 2);
  assert.equal(s.activeId, 'pane-2');
  assert.equal(activePane(s).fileId, 'f2');
  assert.equal(canAddPane(s), false);
  assert.equal(addPane(s, 'f3', 'x.js'), s, 'full view is unchanged');
  assert.equal(paneCount(s), MAX_PANES);
});

test('closePane never removes the last pane and refocuses a neighbour', () => {
  const s = initialSplitState('f1', 'app.js');
  const last = closePane(s, 'pane-1');
  assert.equal(last.closed, false);
  assert.equal(last.state, s);
  assert.equal(last.focusId, 'pane-1');

  const two = addPane(s, 'f2', 'utils.js');
  const closed = closePane(two, 'pane-2');
  assert.equal(closed.closed, true);
  assert.equal(closed.removedId, 'pane-2');
  assert.equal(closed.focusId, 'pane-1');
  assert.equal(closed.state.panes.length, 1);
});

test('closing an inactive pane keeps the current focus', () => {
  const two = addPane(initialSplitState('f1', 'a.js'), 'f2', 'b.js');
  const closed = closePane(two, 'pane-1');
  assert.equal(closed.focusId, 'pane-2');
  assert.equal(paneById(closed.state, 'pane-1'), null);
});

test('setActivePane, setPaneFile and swapPanes are pure and update the right pane', () => {
  const s = addPane(initialSplitState('f1', 'a.js'), 'f2', 'b.js');
  const focused = setActivePane(s, 'pane-1');
  assert.equal(focused.activeId, 'pane-1');
  assert.equal(s.activeId, 'pane-2', 'original state untouched');
  assert.equal(setActivePane(s, 'missing'), s);

  const swapped = swapPanes(s);
  assert.equal(paneById(swapped, 'pane-1').fileId, 'f2');
  assert.equal(paneById(swapped, 'pane-2').fileId, 'f1');

  const changed = setPaneFile(s, 'pane-2', 'f9', 'z.js');
  assert.equal(paneById(changed, 'pane-2').label, 'z.js');
  assert.equal(paneById(s, 'pane-2').label, 'b.js');
});

test('setScrollSync toggles the preference without dropping panes', () => {
  const s = initialSplitState('f1', 'a.js');
  const off = setScrollSync(s, false);
  assert.equal(off.scrollSync, false);
  assert.equal(off.panes.length, 1);
  assert.equal(setScrollSync(off, true).scrollSync, true);
});

test('neighborPaneId cycles focus between open panes', () => {
  const s = addPane(initialSplitState('f1', 'a.js'), 'f2', 'b.js');
  assert.equal(neighborPaneId(s, 'pane-1', 1), 'pane-2');
  assert.equal(neighborPaneId(s, 'pane-2', 1), 'pane-1');
  assert.equal(neighborPaneId(s, 'pane-1', -1), 'pane-2');
  assert.equal(neighborPaneId(initialSplitState('f1'), 'pane-1', 1), 'pane-1');
});

test('paneFlex gives full width to one pane and half to two', () => {
  assert.equal(paneFlex(0, 1), '1 1 100%');
  assert.equal(paneFlex(0, 2), '1 1 50%');
  assert.equal(paneFlex(1, 2), '1 1 50%');
});

test('scrollRatio and scrollTopFromRatio round-trip and clamp', () => {
  assert.equal(scrollRatio(25, 150, 100), 0.5);
  assert.equal(scrollRatio(0, 100, 100), 0, 'no scrollable area');
  assert.equal(scrollRatio(-10, 200, 100), 0);
  assert.equal(scrollRatio(999, 200, 100), 1);
  assert.equal(scrollRatio(NaN, 200, 100), 0);
  assert.equal(scrollTopFromRatio(0.5, 300, 100), 100);
  assert.equal(scrollTopFromRatio(2, 300, 100), 200, 'ratio clamped to 1');
  assert.equal(scrollTopFromRatio(-1, 300, 100), 0);
});

test('syncScrollTop mirrors the proportional position across differently sized panes', () => {
  const source = { scrollTop: 50, scrollHeight: 200, clientHeight: 100 }; // 50%
  const target = { scrollTop: 0, scrollHeight: 500, clientHeight: 100 };
  assert.equal(syncScrollTop(source, target), 200, '50% of (500-100)');

  const tallerSource = { scrollTop: 400, scrollHeight: 1000, clientHeight: 200 }; // 50%
  assert.equal(syncScrollTop(tallerSource, target), 200);
});

test('shouldIgnoreScrollEvent suppresses echo events from the driven pane', () => {
  assert.equal(shouldIgnoreScrollEvent('pane-2', 'pane-2'), true);
  assert.equal(shouldIgnoreScrollEvent('pane-1', 'pane-2'), false);
  assert.equal(shouldIgnoreScrollEvent('pane-1', null), false);
});
