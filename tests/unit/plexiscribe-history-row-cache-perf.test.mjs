// Perf regression for the PlexiScribe history list renderer in
// src/js/plexiscribe/history-ui.js (renderList).
//
// Version timestamps, summaries, and per-op preview timestamps are all
// cached per panel (see the list-mount and preview-op-timestamp-cache
// tests), but renderList() still rebuilt every visible row's DOM from
// scratch on EVERY filter keystroke: ~7 createElement calls and 3 event
// listeners per row (140 createElement calls per keystroke for a
// 20-version panel, measured) for rows whose version, summary, and
// formatted timestamp never change during a panel's lifetime.
//
// Rows are now built once per panel and cached by version index; later
// renders re-append the retained row node into the mount fragment, so a
// keystroke costs zero createElement calls and zero new listeners while
// still mounting via one list.replaceChildren(fragment). The rename
// handler already refreshes a row's label and accessible names in place,
// so reused rows never go stale, and filtering a row out and back
// returns the identical node (with any rename intact).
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
const realCreateElement = window.document.createElement.bind(window.document);
window.document.createElement = (tag) => {
  createElementCalls += 1;
  return realCreateElement(tag);
};

function makeUi(restoreDocument) {
  return createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument: restoreDocument || function () {},
  });
}

// 20 versions (one actor bucket each, oldest first), 2 ops per version.
function makeOps(versionCount = 20, opsPerVersion = 2) {
  const ops = [];
  let seq = 0;
  for (let v = 0; v < versionCount; v++) {
    for (let k = 0; k < opsPerVersion; k++) {
      ops.push({
        seq: ++seq,
        created_at: 1700000000000 + v * 600000 + k,
        actor_id: 'u' + v,
        op: { op_type: 'edit' },
      });
    }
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

test('filter keystrokes create zero row elements and reuse the retained rows', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20));
  const list = panel.querySelector('.plexiscribe-history-list');
  assert.equal(rowsOf(panel).length, 20);
  const firstRow = rowsOf(panel)[0];

  let mounts = 0;
  const origReplace = list.replaceChildren.bind(list);
  list.replaceChildren = (...args) => {
    mounts += 1;
    return origReplace(...args);
  };

  // 'u' matches every version, so it keeps the initially mounted
  // visible set and does not remount it; the other two change the set
  // and mount exactly once each.
  for (const [needle, expectedRows, expectedMounts] of [['u', 20, 0], ['u1', 11, 1], ['', 20, 1]]) {
    createElementCalls = 0;
    mounts = 0;
    typeFilter(panel, needle);
    assert.equal(createElementCalls, 0,
      `keystroke '${needle}' builds no row elements (was ~7 per row)`);
    assert.equal(mounts, expectedMounts,
      `keystroke '${needle}' mounts ${expectedMounts}x via replaceChildren`);
    assert.equal(rowsOf(panel).length, expectedRows);
  }
  assert.equal(rowsOf(panel)[0], firstRow,
    'the newest row node is retained across renders, not rebuilt');
  assert.match(rowsOf(panel)[0].querySelector('.plexiscribe-history-actor').textContent, /by user u19/);
});

test('a renamed row keeps its label, handlers, and node across filtering', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20));
  const row = rowsOf(panel)[0];
  const labelInput = row.querySelector('.plexiscribe-history-label-input');
  labelInput.value = 'Checkpoint';
  labelInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(row.querySelector('.plexiscribe-history-label').textContent.startsWith('Checkpoint · '), true);
  assert.equal(
    row.querySelectorAll('.plexiscribe-history-actions button')[0].getAttribute('aria-label'),
    'Preview Checkpoint',
  );

  // Filter the renamed row out, then back in: the identical node returns
  // with its rename and its preview handler still attached.
  typeFilter(panel, 'zzz-no-match');
  assert.equal(rowsOf(panel).length, 0);
  createElementCalls = 0;
  typeFilter(panel, '');
  assert.equal(createElementCalls, 0, 'restoring filtered rows builds nothing');
  assert.equal(rowsOf(panel)[0], row);
  assert.equal(row.querySelector('.plexiscribe-history-label').textContent.startsWith('Checkpoint · '), true);

  row.querySelectorAll('.plexiscribe-history-actions button')[0].click();
  const preview = panel.querySelector('.plexiscribe-history-preview');
  assert.equal(preview.classList.contains('hidden'), false);
  assert.equal(preview.querySelectorAll('.plexiscribe-history-preview-ops li').length, 2);
});

test('a reused snapshot row still restores its snapshot', () => {
  document.body.innerHTML = '';
  const restored = [];
  const ops = [
    { seq: 1, created_at: 1000, actor_id: 'u1', op: { op_type: 'set_text' } },
    { seq: 2, created_at: 2000, actor_id: 'u2', op: { op_type: 'replace_all', fullContent: '<h1>Brief</h1>' } },
  ];
  const panel = makeUi((snapshot) => restored.push(snapshot)).renderHistoryPanel(ops);
  const snapshotRow = rowsOf(panel)[0];

  createElementCalls = 0;
  typeFilter(panel, 'u'); // matches both actors; full reuse render
  assert.equal(createElementCalls, 0);
  assert.equal(rowsOf(panel)[0], snapshotRow);

  const buttons = snapshotRow.querySelectorAll('.plexiscribe-history-actions button');
  assert.equal(buttons[1].textContent, 'Restore');
  buttons[1].click();
  assert.deepEqual(restored, ['<h1>Brief</h1>']);
});

test('source caches rows per version index instead of rebuilding them per keystroke', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /const rowCache = new Map\(\)/,
    'rows are cached for the panel lifetime');
  assert.equal(src.includes('rowCache.get(index)'), true,
    'renderList reads the retained row before building');
  assert.equal(src.includes('rowCache.set(index, row)'), true,
    'the first render of a row populates the cache');
});
