// Perf regression for the PlexiScribe history *preview* renderer in
// src/js/plexiscribe/history-ui.js (showPreview).
//
// The version list already mounts via one fragment per keystroke, but the
// preview pane -- live in the already-mounted panel -- was rebuilt with
// preview.innerHTML = '' followed by one appendChild per section
// (heading, summary, snapshot snippet, ops list): 4-5 live DOM mutations
// per preview open, each invalidating style/layout, for nodes built
// detached anyway. showPreview also re-ran summarizeVersion(version),
// re-walking every op, even though renderHistoryPanel() already
// precomputed that exact summary once for the row/filter.
//
// It now builds all sections into a detached DocumentFragment, mounts
// them with a single replaceChildren(fragment), and reuses the
// precomputed summary passed from the row. A 30-op preview drops from
// 60 op_type reads (summarize + ops list) to 30, and from 3 live
// appends (+ innerHTML clear) to 1 mount. Operation counts are the
// primary assertions (deterministic); scalar/attribute checks only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

let opTypeReads = 0;
function instrumentedOps(count = 30) {
  const ops = [];
  for (let i = 0; i < count; i += 1) {
    ops.push({
      seq: i + 1,
      created_at: 1700000000000 + i * 1000,
      actor_id: 'u1',
      op: {
        get op_type() {
          opTypeReads += 1;
          return 'edit';
        },
      },
    });
  }
  return ops;
}

function makePanel(ops) {
  document.body.innerHTML = '';
  const ui = createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
  });
  return ui.renderHistoryPanel(ops);
}

test('preview mounts via one fragment with zero live appends and no re-summary', () => {
  opTypeReads = 0;
  const panel = makePanel(instrumentedOps(30));
  const preview = panel.querySelector('.plexiscribe-history-preview');
  assert.equal(typeof preview.replaceChildren, 'function');

  const counts = { liveAppends: 0, mounts: 0 };
  const origAppend = preview.appendChild.bind(preview);
  let appending = false;
  preview.appendChild = (node) => {
    if (appending) return origAppend(node);
    appending = true;
    try {
      if (node && node.nodeType === 1) counts.liveAppends += 1;
      return origAppend(node);
    } finally { appending = false; }
  };
  const origReplace = preview.replaceChildren.bind(preview);
  preview.replaceChildren = (...args) => {
    counts.mounts += 1;
    return origReplace(...args);
  };

  const before = opTypeReads;
  panel.querySelector('.plexiscribe-history-actions button').click();

  assert.equal(counts.liveAppends, 0, 'no per-section appends to the live preview');
  assert.equal(counts.mounts, 1, 'all preview sections mount in one replaceChildren');
  // Only the ops <li> text reads op_type now (30). Re-summarizing the
  // version would add a second 30-read pass over the same ops.
  assert.equal(opTypeReads - before, 30, 'preview reuses the precomputed summary');
  assert.equal(preview.classList.contains('hidden'), false);
  assert.equal(preview.querySelectorAll('.plexiscribe-history-preview-ops li').length, 30);
  assert.match(
    preview.querySelector('.plexiscribe-history-preview-summary').textContent,
    /30 edit/,
  );
});

test('snapshot preview still shows the snippet and mounts once', () => {
  const ops = [
    { seq: 1, created_at: 1000, actor_id: 'u1', op: { op_type: 'set_text' } },
    { seq: 2, created_at: 2000, actor_id: 'u2', op: { op_type: 'replace_all', fullContent: '<h1>First draft</h1><p>Hello world</p>' } },
  ];
  const panel = makePanel(ops);
  const preview = panel.querySelector('.plexiscribe-history-preview');
  const counts = { liveAppends: 0, mounts: 0 };
  const origAppend = preview.appendChild.bind(preview);
  let appending = false;
  preview.appendChild = (node) => {
    if (appending) return origAppend(node);
    appending = true;
    try {
      if (node && node.nodeType === 1) counts.liveAppends += 1;
      return origAppend(node);
    } finally { appending = false; }
  };
  const origReplace = preview.replaceChildren.bind(preview);
  preview.replaceChildren = (...args) => {
    counts.mounts += 1;
    return origReplace(...args);
  };

  // Newest-first rows: the snapshot row is first; its first button in the
  // actions cell (before Restore) is Preview.
  const buttons = panel.querySelectorAll('.plexiscribe-history-actions button');
  buttons[0].click();

  assert.equal(counts.liveAppends, 0);
  assert.equal(counts.mounts, 1);
  assert.equal(preview.classList.contains('hidden'), false);
  assert.match(
    preview.querySelector('.plexiscribe-history-preview-snippet').textContent,
    /First draft Hello world/,
  );
  assert.equal(preview.querySelectorAll('.plexiscribe-history-preview-ops li').length, 1);
});

test('preview source keeps the fragment mount and drops live section appends', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.equal(src.includes('preview.replaceChildren(fragment)'), true);
  assert.equal(src.includes('preview.appendChild(heading)'), false);
  assert.equal(src.includes('preview.appendChild(summary)'), false);
  assert.equal(src.includes('preview.appendChild(opsList)'), false);
});
