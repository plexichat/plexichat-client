// Perf regression for repeat history-panel opens whose op log is
// unchanged, in src/js/plexiscribe/history-ui.js (renderHistoryPanel).
//
// The panel-internal paths were already retained: a consecutive
// same-version preview click mounts nothing, and filter keystrokes
// that keep the same visible rows neither rebuild nor remount. But
// re-opening the panel while it was already mounted -- a repeat
// toolbar click whose getArtifactOps fetch resolved to the same log,
// or a duplicate renderHistoryPanel() call -- closed and rebuilt the
// entire panel (measured at HEAD: 149 createElement calls + 1
// fragment for a 20-version panel), discarding the filter text,
// focus, uncommitted label edits, and shown preview. Retention now
// extends across the reopen: identical ops for the same artifact
// while the panel is still mounted return the mounted panel with
// zero builds, while a changed op log, an artifact switch, or an
// explicit close still rebuilds exactly once.
//
// Operation counts and node identity are the primary assertions
// (deterministic); all checks are scalar/attribute only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

let createElementCalls = 0;
let fragmentCalls = 0;
const realCreateElement = window.document.createElement.bind(window.document);
window.document.createElement = (tag) => {
  createElementCalls += 1;
  return realCreateElement(tag);
};
const realCreateFragment = window.document.createDocumentFragment.bind(window.document);
window.document.createDocumentFragment = () => {
  fragmentCalls += 1;
  return realCreateFragment();
};

function makeUi(state) {
  return createHistoryUi({
    state: state || { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
  });
}

// 20 versions, newest last: 19 one-op edits plus a closing snapshot.
function makeOps(versionCount = 20) {
  const ops = [];
  let seq = 0;
  for (let v = 0; v < versionCount; v++) {
    const last = v === versionCount - 1;
    ops.push({
      seq: ++seq,
      created_at: 1700000000000 + v * 600000,
      actor_id: 'u' + v,
      op: last
        ? { op_type: 'replace_all', fullContent: '<p>snapshot</p>' }
        : { op_type: 'edit' },
    });
  }
  return ops;
}

function resetCounts() {
  createElementCalls = 0;
  fragmentCalls = 0;
}

function previewButtons(panel) {
  return [...panel.querySelectorAll('.plexiscribe-history-row')]
    .map((row) => row.querySelector('.plexiscribe-history-actions button'));
}

test('re-rendering with the same ops while mounted neither rebuilds nor replaces the panel', () => {
  document.body.innerHTML = '';
  const ui = makeUi();
  const ops = makeOps(20);
  const panel = ui.renderHistoryPanel(ops);
  assert.equal(panel.querySelectorAll('.plexiscribe-history-row').length, 20);

  // Put user state on the mounted panel: a shown preview, a filter
  // needle, and focus in the filter. A repeat render whose fetch
  // resolved to fresh-but-equal ops (the openHistory refetch path)
  // must keep all of it.
  previewButtons(panel)[0].click();
  const preview = panel.querySelector('.plexiscribe-history-preview');
  assert.equal(preview.classList.contains('hidden'), false);
  const filter = panel.querySelector('.plexiscribe-history-filter');
  filter.value = 'edit';
  filter.dispatchEvent(new window.Event('input', { bubbles: true }));
  filter.focus();

  resetCounts();
  const again = ui.renderHistoryPanel(makeOps(20));
  assert.equal(createElementCalls, 0,
    'identical-ops reopen builds nothing (was 149 createElement calls)');
  assert.equal(fragmentCalls, 0,
    'identical-ops reopen creates no fragment (was 1)');
  assert.ok(again === panel, 'the mounted panel node is returned as-is');
  assert.equal(panel.parentNode === document.body, true, 'the panel stays mounted');
  assert.equal(filter.value, 'edit', 'the filter text survives the reopen');
  assert.equal(preview.classList.contains('hidden'), false, 'the shown preview survives');
  assert.match(preview.textContent, /Saved revision/);
  assert.ok(panel.contains(document.activeElement), 'focus stays inside the panel');

  // The exact same array reference is likewise free.
  resetCounts();
  const third = ui.renderHistoryPanel(ops);
  assert.equal(createElementCalls, 0, 'same-array repeat builds nothing');
  assert.ok(third === panel, 'same-array repeat returns the mounted panel');
});

test('a changed op log, an artifact switch, or a close still rebuilds exactly once', () => {
  document.body.innerHTML = '';
  const state = { artifactId: 'a1', historyLabels: Object.create(null) };
  const ui = makeUi(state);
  const panel = ui.renderHistoryPanel(makeOps(20));

  // One more op: the log changed, so the panel rebuilds.
  resetCounts();
  const rebuilt = ui.renderHistoryPanel(makeOps(21));
  assert.ok(createElementCalls > 0, 'a changed op log rebuilds the panel');
  assert.ok(rebuilt !== panel, 'a changed op log returns a fresh panel');
  assert.equal(panel.parentNode, null, 'the old panel was removed');
  assert.equal(rebuilt.querySelectorAll('.plexiscribe-history-row').length, 21);

  // Same ops, different artifact: never serve the previous panel.
  state.artifactId = 'a2';
  resetCounts();
  const otherArtifact = ui.renderHistoryPanel(makeOps(21));
  assert.ok(createElementCalls > 0, 'an artifact switch rebuilds even for equal ops');
  assert.ok(otherArtifact !== rebuilt, 'an artifact switch returns a fresh panel');

  // Explicit close clears retention: reopening the same ops builds fresh.
  ui.closeHistory();
  assert.equal(document.getElementById('plexiscribe-history-panel'), null);
  resetCounts();
  const reopened = ui.renderHistoryPanel(makeOps(21));
  assert.ok(createElementCalls > 0, 'reopen after an explicit close rebuilds');
  assert.ok(reopened !== otherArtifact, 'reopen after close returns a fresh panel');
  assert.equal(reopened.parentNode === document.body, true, 'the reopened panel is mounted');
});

test('source tracks the mounted panel and its ops instead of rebuilding on identical reopen', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /let lastRenderedPanel = null;/,
    'the last built panel is tracked for the ui lifetime');
  assert.match(src, /historyOpsUnchanged\(lastRenderedOps, opsArray\)/,
    'renderHistoryPanel compares the incoming ops before rebuilding');
  assert.match(src, /document\.getElementById\('plexiscribe-history-panel'\) === lastRenderedPanel/,
    'the retained panel is only reused while still mounted');
});
