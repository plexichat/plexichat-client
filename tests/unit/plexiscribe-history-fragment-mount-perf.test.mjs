// Perf regression for the PlexiScribe revision-history list renderer in
// src/js/plexiscribe/history-ui.js.
//
// renderList() runs on every filter keystroke and appended every visible
// version row straight to the live .plexiscribe-history-list inside the
// already-mounted panel -- O(rows) live-DOM insertions (each invalidating
// style/layout in the open panel) -- even though each row was built
// detached. The channel topic-history and channel lists already mount via
// one DocumentFragment (c6ab1aaa, 77043f41); this history list was a
// remaining live mount.
//
// It now builds rows (and the empty state) into a detached
// DocumentFragment and mounts once per render with
// list.replaceChildren(fragment) -- one live mutation that also clears
// the previous rows, instead of an innerHTML='' clear plus a fragment
// append. A 20-version keystroke render drops from 20 live list appends
// (then an innerHTML clear plus a fragment append) to zero live appends
// and a single replaceChildren mount. Operation counts are the primary assertions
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

function makeUi() {
  return createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
  });
}

// 20 versions (one actor bucket each, oldest first in the op log), 2 ops
// per version. groupHistoryOps() returns them newest first.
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

// Count appends on the live list only; appends to the fragment and to
// detached rows are not list appends. happy-dom re-invokes appendChild
// per fragment child, so count only the outermost call.
function countMounts(list) {
  const counts = { mounts: 0, liveAppends: 0 };
  const origAppend = list.appendChild.bind(list);
  let appending = false;
  let mounting = false;
  list.appendChild = (node) => {
    if (appending || mounting) return origAppend(node);
    appending = true;
    try {
      counts.liveAppends += 1;
      return origAppend(node);
    } finally { appending = false; }
  };
  const origReplace = list.replaceChildren.bind(list);
  list.replaceChildren = (...args) => {
    counts.mounts += 1;
    mounting = true;
    try {
      return origReplace(...args);
    } finally { mounting = false; }
  };
  return counts;
}

function typeFilter(panel, value) {
  const input = panel.querySelector('.plexiscribe-history-filter');
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('history rows mount via one fragment with zero live appends per keystroke', () => {
  const panel = makeUi().renderHistoryPanel(makeOps(20));
  const list = panel.querySelector('.plexiscribe-history-list');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 20);

  const counts = countMounts(list);
  typeFilter(panel, 'u'); // matches every version: the already-mounted
  // visible set is unchanged, so it is not remounted (see the
  // same-visible-remount perf test); rows stay mounted with no appends.

  assert.equal(counts.liveAppends, 0, 'no per-row appends to the live list');
  assert.equal(counts.mounts, 0, 'an unchanged visible set is not remounted');

  const rows = [...list.querySelectorAll('.plexiscribe-history-row')];
  assert.equal(rows.length, 20);
  // Newest version first, unchanged by the skipped remount.
  assert.match(rows[0].querySelector('.plexiscribe-history-actor').textContent, /by user u19/);
  assert.match(rows[19].querySelector('.plexiscribe-history-actor').textContent, /by user u0/);
  assert.match(rows[0].querySelector('.plexiscribe-history-label').textContent, /Edits/);

  // A keystroke that changes the visible set still mounts all of its
  // rows in exactly one fragment replaceChildren, with no live appends.
  typeFilter(panel, 'u1'); // subset: u19..u10 and u1
  assert.equal(counts.liveAppends, 0, 'no per-row appends to the live list');
  assert.equal(counts.mounts, 1, 'all rows replace the old rows in one replaceChildren mount');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 11);
});

test('empty filter result also mounts through the fragment path', () => {
  const panel = makeUi().renderHistoryPanel(makeOps(3));
  const list = panel.querySelector('.plexiscribe-history-list');
  const counts = countMounts(list);

  typeFilter(panel, 'zzz-no-match');

  assert.equal(counts.liveAppends, 0);
  assert.equal(counts.mounts, 1, 'the empty state mounts via one replaceChildren');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 0);
  assert.equal(
    list.querySelector('.plexiscribe-history-empty').textContent,
    'No versions match that filter.',
  );
});

test('renderer source keeps the fragment mount and drops live row appends', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.equal(src.includes('const fragment = document.createDocumentFragment();'), true);
  assert.equal(src.includes('fragment.appendChild(row)'), true);
  assert.equal(src.includes('list.appendChild(row)'), false,
    'rows are no longer appended to the live list one by one');
  assert.equal(src.includes('list.replaceChildren(fragment)'), true,
    'rows mount (and clear) via one replaceChildren per render');
  assert.equal(src.includes("list.innerHTML = ''"), false,
    'the live list is no longer cleared with innerHTML per keystroke');
});
