// Perf regression for consecutive same-version preview opens in
// src/js/plexiscribe/history-ui.js (showPreview).
//
// Built sections are already retained per version (see the sibling
// preview-sections cache test), so re-opening a version builds zero
// elements and reads zero op types. The one cost still paid on EVERY
// open was the mount itself: each click -- including clicking Preview
// for the version already shown -- created a DocumentFragment and
// remounted the identical retained sections with
// preview.replaceChildren(fragment) (measured: 1 fragment + 1 mount
// per consecutive repeat click, moving the same nodes to the same
// place inside an aria-live region, which also risks a duplicate
// announcement of unchanged content). showPreview() now tracks the
// version currently mounted, mirroring the empty-state paragraph
// retention: a consecutive repeat click for that version neither
// rebuilds nor remounts. Switching to another version (A -> B -> A)
// still mounts exactly once per switch, with zero builds on return.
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

// Three one-op versions, newest first: u2 (row 0), u1 (row 1), u0 (row 2).
function makeOps() {
  const ops = [];
  let seq = 0;
  for (let v = 0; v < 3; v++) {
    ops.push({
      seq: ++seq,
      created_at: 1700000000000 + v * 600000,
      actor_id: 'u' + v,
      op: { op_type: 'edit' },
    });
  }
  return ops;
}

function previewButton(panel, rowIndex) {
  return panel.querySelectorAll('.plexiscribe-history-row')[rowIndex]
    .querySelectorAll('.plexiscribe-history-actions button')[0];
}

function previewOf(panel) {
  return panel.querySelector('.plexiscribe-history-preview');
}

function countMounts(preview) {
  const counts = { mounts: 0 };
  const origReplace = preview.replaceChildren.bind(preview);
  preview.replaceChildren = (...args) => {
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

test('clicking Preview for the already-shown version neither rebuilds nor remounts', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps());
  const preview = previewOf(panel);
  const counts = countMounts(preview);

  previewButton(panel, 0).click();
  assert.equal(counts.mounts, 1, 'first preview mounts once');
  assert.equal(preview.classList.contains('hidden'), false);
  const firstHeading = preview.querySelector('.plexiscribe-history-preview-title');
  const firstOpsList = preview.querySelector('.plexiscribe-history-preview-ops');
  assert.match(firstHeading.textContent, /by u2/);

  resetCounts(counts);
  previewButton(panel, 0).click();
  assert.equal(createElementCalls, 0,
    'consecutive repeat preview builds nothing');
  assert.equal(fragmentCalls, 0,
    'consecutive repeat preview creates no fragment (was 1: a fresh mount fragment)');
  assert.equal(counts.mounts, 0,
    'consecutive repeat preview does not remount the identical sections (was 1 mount)');
  assert.ok(preview.querySelector('.plexiscribe-history-preview-title') === firstHeading,
    'the retained heading node stays mounted');
  assert.ok(preview.querySelector('.plexiscribe-history-preview-ops') === firstOpsList,
    'the retained ops list node stays mounted');
  assert.equal(preview.classList.contains('hidden'), false);

  // A third consecutive click is still free.
  resetCounts(counts);
  previewButton(panel, 0).click();
  assert.equal(fragmentCalls, 0, 'every consecutive repeat click stays fragment-free');
  assert.equal(counts.mounts, 0, 'every consecutive repeat click stays mount-free');
});

test('switching previews still mounts once per switch and reuses retained sections', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps());
  const preview = previewOf(panel);
  const counts = countMounts(preview);

  previewButton(panel, 0).click();
  const firstHeading = preview.querySelector('.plexiscribe-history-preview-title');

  // A -> B: a different version mounts exactly once.
  resetCounts(counts);
  previewButton(panel, 1).click();
  assert.equal(counts.mounts, 1, 'switching to another version mounts once');
  assert.match(
    preview.querySelector('.plexiscribe-history-preview-title').textContent,
    /by u1/,
  );

  // B -> A: return mounts the retained sections once, with zero builds.
  resetCounts(counts);
  previewButton(panel, 0).click();
  assert.equal(createElementCalls, 0, 'returning to a previewed version builds nothing');
  assert.equal(fragmentCalls, 1, 'returning mounts via one fragment');
  assert.equal(counts.mounts, 1, 'returning mounts exactly once');
  assert.ok(preview.querySelector('.plexiscribe-history-preview-title') === firstHeading,
    'the retained heading node itself is re-mounted');

  // And a consecutive repeat of the returned-to version is free again.
  resetCounts(counts);
  previewButton(panel, 0).click();
  assert.equal(fragmentCalls, 0, 'repeat after returning creates no fragment');
  assert.equal(counts.mounts, 0, 'repeat after returning does not remount');
});

test('source tracks the shown preview version instead of remounting it per click', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /let shownPreviewVersion = null;/,
    'the currently shown preview version is tracked for the panel lifetime');
  assert.match(src, /shownPreviewVersion === version/,
    'showPreview skips the mount when the requested version is already shown');
  assert.equal(src.includes('shownPreviewVersion = version;'), true,
    'showPreview records the version it mounts');
});
