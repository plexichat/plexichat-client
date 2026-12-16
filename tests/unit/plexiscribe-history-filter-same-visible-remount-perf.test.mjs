// Perf regression for repeat filter keystrokes whose visible set does
// not change, in src/js/plexiscribe/history-ui.js (renderList).
//
// Rows, the empty-state paragraph, and preview sections already survive
// across keystrokes/opens without rebuilds, and a consecutive same-
// version preview click no longer remounts. But the non-empty list
// still paid one DocumentFragment + one list.replaceChildren mount
// (moving every retained row) on EVERY keystroke, including keystrokes
// that left the visible set identical: narrowing "e" -> "ed" -> "edi"
// -> "edit" against summaries that all contain "edit", a repeat
// keystroke, or a trailing-space/case-only change (measured at HEAD:
// 1 fragment + 1 mount + 20 row moves per such keystroke for a
// 20-version panel, remounting identical rows into the same place).
// renderList() now tracks the mounted visible-row signature, mirroring
// the empty-state retention: an unchanged visible set neither rebuilds
// nor remounts, while a changed visible set still mounts exactly once
// with zero builds (retained rows), including returning from the
// empty state.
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

function makeUi() {
  return createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
  });
}

// 20 one-op "edit" versions, newest first after grouping: u19 .. u0.
// Every haystack (actor + "1 edit" summary + "Edits" label) contains
// "e", "ed", "edi", and "edit", so those needles all match all rows.
function makeOps(versionCount = 20) {
  const ops = [];
  let seq = 0;
  for (let v = 0; v < versionCount; v++) {
    ops.push({
      seq: ++seq,
      created_at: 1700000000000 + v * 600000,
      actor_id: 'u' + v,
      op: { op_type: 'edit' },
    });
  }
  return ops;
}

function typeFilter(panel, value) {
  const input = panel.querySelector('.plexiscribe-history-filter');
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function rowsOf(panel) {
  return [...panel.querySelectorAll('.plexiscribe-history-row')];
}

function countMounts(list) {
  const counts = { mounts: 0 };
  const origReplace = list.replaceChildren.bind(list);
  list.replaceChildren = (...args) => {
    counts.mounts += 1;
    return origReplace(...args);
  };
  return counts;
}

function resetCounts(counts) {
  createElementCalls = 0;
  fragmentCalls = 0;
  counts.mounts = 0;
}

test('filter keystrokes that keep the same visible rows neither rebuild nor remount them', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20));
  const list = panel.querySelector('.plexiscribe-history-list');
  const counts = countMounts(list);
  assert.equal(rowsOf(panel).length, 20);
  const firstRow = rowsOf(panel)[0];
  const lastRow = rowsOf(panel)[19];

  // Each needle matches every row, so the visible set never changes.
  for (const needle of ['e', 'ed', 'edi', 'edit', 'edit ', 'EDIT']) {
    resetCounts(counts);
    typeFilter(panel, needle);
    assert.equal(createElementCalls, 0,
      `keystroke '${needle}' builds nothing`);
    assert.equal(fragmentCalls, 0,
      `keystroke '${needle}' creates no fragment (was 1 per identical-visible keystroke)`);
    assert.equal(counts.mounts, 0,
      `keystroke '${needle}' does not remount the identical rows (was 1 mount)`);
    assert.equal(rowsOf(panel).length, 20);
  }
  assert.ok(rowsOf(panel)[0] === firstRow, 'the retained first row node stays mounted');
  assert.ok(rowsOf(panel)[19] === lastRow, 'the retained last row node stays mounted');

  // A repeat keystroke with the exact same needle is likewise free,
  // and a renamed label on a mounted row survives the skipped renders.
  const labelInput = firstRow.querySelector('.plexiscribe-history-label-input');
  labelInput.value = 'Checkpoint';
  labelInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.match(firstRow.querySelector('.plexiscribe-history-label').textContent, /^Checkpoint · /);
  resetCounts(counts);
  typeFilter(panel, 'EDIT');
  assert.equal(counts.mounts, 0, 'same-needle repeat after a rename does not remount');
  assert.match(firstRow.querySelector('.plexiscribe-history-label').textContent, /^Checkpoint · /);
});

test('a changed visible set still mounts exactly once per change, with zero builds', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20));
  const list = panel.querySelector('.plexiscribe-history-list');
  const counts = countMounts(list);

  // All rows -> subset (u1 and u10..u19): one mount, no builds of any
  // kind (retained rows). Building the fragment itself is the one
  // allowed fragment for a real change.
  resetCounts(counts);
  typeFilter(panel, 'u1');
  assert.equal(createElementCalls, 0, 'narrowing to a subset builds no elements');
  assert.equal(fragmentCalls, 1, 'a real visible-set change mounts via one fragment');
  assert.equal(counts.mounts, 1, 'a real visible-set change mounts exactly once');
  assert.equal(rowsOf(panel).length, 11);

  // Same subset again: free.
  resetCounts(counts);
  typeFilter(panel, 'u1');
  assert.equal(fragmentCalls, 0, 'repeating the same subset creates no fragment');
  assert.equal(counts.mounts, 0, 'repeating the same subset does not remount');

  // Back to all rows: one mount, zero builds (retained rows return).
  resetCounts(counts);
  typeFilter(panel, '');
  assert.equal(createElementCalls, 0, 'returning to all rows builds nothing');
  assert.equal(counts.mounts, 1, 'returning to all rows mounts exactly once');
  assert.equal(rowsOf(panel).length, 20);

  // Through the empty state and back: rows remount once (the signature
  // was cleared by the empty state), still with zero builds.
  typeFilter(panel, 'zzzz');
  assert.equal(rowsOf(panel).length, 0);
  resetCounts(counts);
  typeFilter(panel, '');
  assert.equal(createElementCalls, 0, 'rows returning from the empty state build nothing');
  assert.equal(counts.mounts, 1, 'rows returning from the empty state mount exactly once');
  assert.equal(rowsOf(panel).length, 20);
});

test('source tracks the mounted visible signature instead of remounting it per keystroke', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /let shownVisibleSignature = null;/,
    'the currently mounted visible-row signature is tracked for the panel lifetime');
  assert.match(src, /visibleSignature === shownVisibleSignature/,
    'renderList skips the mount when the visible indices are unchanged');
  assert.equal(src.includes('shownVisibleSignature = visibleSignature;'), true,
    'renderList records the signature it mounts');
});
