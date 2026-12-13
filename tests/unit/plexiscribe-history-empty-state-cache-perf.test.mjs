// Perf regression for the PlexiScribe history no-results paragraph in
// src/js/plexiscribe/history-ui.js (renderList).
//
// Version rows, summaries, timestamps, filter haystacks, and preview
// sections are all cached for the panel lifetime (see the sibling perf
// tests), but the empty-state paragraph was the one node still rebuilt on
// every render: while a filter matched nothing, each keystroke paid one
// createElement, one DocumentFragment, and one list.replaceChildren mount
// to swap in a fresh <p> carrying identical text (measured: 1/1/1 per
// no-match keystroke). The paragraph is a pure function of its message --
// one of two fixed strings per panel -- so it is now retained per message
// beside the row cache, and renderList() tracks the message currently
// mounted: repeat no-match keystrokes neither rebuild nor remount it.
// Returning to rows clears the tracked message, so the retained node
// remounts with zero builds when the filter stops matching again.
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

function countMounts(list) {
  const counts = { mounts: 0 };
  const origReplace = list.replaceChildren.bind(list);
  list.replaceChildren = (...args) => {
    counts.mounts += 1;
    return origReplace(...args);
  };
  return counts;
}

function typeFilter(panel, value) {
  const input = panel.querySelector('.plexiscribe-history-filter');
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('repeat no-match keystrokes reuse the retained empty paragraph without remounting', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps());
  const list = panel.querySelector('.plexiscribe-history-list');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 3);
  const counts = countMounts(list);

  createElementCalls = 0;
  fragmentCalls = 0;
  typeFilter(panel, 'zzz-no-match');
  assert.equal(createElementCalls, 1, 'first no-match render builds the empty paragraph once');
  assert.equal(fragmentCalls, 1, 'first no-match render mounts via one fragment');
  assert.equal(counts.mounts, 1, 'transition from rows to empty mounts once');
  const firstEmpty = list.querySelector('.plexiscribe-history-empty');
  assert.equal(firstEmpty.textContent, 'No versions match that filter.');

  createElementCalls = 0;
  fragmentCalls = 0;
  counts.mounts = 0;
  typeFilter(panel, 'zzz-no-match!');
  assert.equal(createElementCalls, 0,
    'repeat no-match render builds nothing (was 1: a fresh empty paragraph)');
  assert.equal(fragmentCalls, 0,
    'repeat no-match render creates no fragment (was 1/1/1 per keystroke)');
  assert.equal(counts.mounts, 0,
    'repeat no-match render does not remount the identical paragraph');
  assert.equal(list.querySelector('.plexiscribe-history-empty'), firstEmpty,
    'the retained empty paragraph node itself stays mounted');
  assert.equal(firstEmpty.textContent, 'No versions match that filter.');

  // Rows return, then the filter stops matching again: the retained node
  // remounts (one mount) but is still never rebuilt.
  typeFilter(panel, '');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 3);
  createElementCalls = 0;
  counts.mounts = 0;
  typeFilter(panel, 'zzz-no-match!!');
  assert.equal(createElementCalls, 0,
    're-entering the empty state reuses the retained paragraph (zero builds)');
  assert.equal(counts.mounts, 1, 'rows -> empty transition mounts exactly once');
  assert.equal(list.querySelector('.plexiscribe-history-empty'), firstEmpty,
    'the same retained empty paragraph node is re-mounted');
});

test('an initially empty history builds its empty paragraph once across keystrokes', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel([]);
  const list = panel.querySelector('.plexiscribe-history-list');
  const firstEmpty = list.querySelector('.plexiscribe-history-empty');
  assert.equal(firstEmpty.textContent, 'No saved revisions yet. Edits are recorded as you type.');

  createElementCalls = 0;
  typeFilter(panel, 'a');
  typeFilter(panel, 'ab');
  assert.equal(createElementCalls, 0,
    'keystrokes against an empty history rebuild no paragraph');
  assert.equal(list.querySelector('.plexiscribe-history-empty'), firstEmpty,
    'the retained empty-history paragraph stays mounted');
});

test('source retains the empty paragraph per message instead of rebuilding per render', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /const emptyNodes = new Map\(\)/,
    'empty paragraphs are retained per message for the panel lifetime');
  assert.equal(src.includes('emptyNodes.get(emptyMessage)'), true,
    'renderList reads the per-message empty-node cache');
  assert.equal(src.includes('emptyNodes.set(emptyMessage, empty)'), true,
    'renderList populates the cache on first build');
  assert.equal(src.includes('shownEmptyMessage !== emptyMessage'), true,
    'renderList skips rebuilding and remounting the already-shown empty state');
});
