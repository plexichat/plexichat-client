// Perf regression for the remaining history-list work in
// src/js/plexiscribe/history-ui.js (renderList / showPreview).
//
// renderList() runs on every filter keystroke against the already-mounted
// panel. Before: it cleared the live list with list.innerHTML = '' and
// then appended the detached fragment (two live mutations per keystroke),
// and it re-ran Intl formatting for every visible version timestamp --
// in the row, again in the label-change handler, and again in the
// preview heading on open -- even though version.created_at never
// changes for the lifetime of a panel.
//
// After: rows (and the empty state) mount with one
// list.replaceChildren(fragment), and each version timestamp is formatted
// once when the panel is built (alongside the precomputed summaries) and
// reused by the row, the rename handler, and the preview heading. For a
// 20-version panel, filter keystrokes drop from 20 Intl format() calls +
// an innerHTML clear + a fragment append to zero format() calls and one
// replaceChildren mount. Operation counts are the primary assertions
// (deterministic); all checks are scalar/attribute only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');
const { clearDateFormatterCache } = await import('../../src/js/ui/format.js');

const RealDateTimeFormat = Intl.DateTimeFormat;
let formatCalls = 0;

// Count Intl.DateTimeFormat#format() calls. The shared formatter is built
// lazily from the global Intl.DateTimeFormat, so installing the counting
// subclass (with a cleared cache) before building a panel attributes
// every format in that panel build/render to this counter.
function installCountingFormatter() {
  formatCalls = 0;
  globalThis.Intl.DateTimeFormat = class extends RealDateTimeFormat {
    format(...args) {
      formatCalls += 1;
      return super.format(...args);
    }
  };
  clearDateFormatterCache();
}
function restoreFormatter() {
  globalThis.Intl.DateTimeFormat = RealDateTimeFormat;
  clearDateFormatterCache();
}
test.afterEach(() => restoreFormatter());

function makeUi() {
  return createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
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

test('filter keystrokes mount once via replaceChildren and format zero timestamps', () => {
  installCountingFormatter();
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20));
  const list = panel.querySelector('.plexiscribe-history-list');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 20);
  // One format per version, paid once when the panel is built.
  assert.equal(formatCalls, 20, 'each version timestamp formats once at build');

  const counts = countMounts(list);
  const before = formatCalls;
  for (const needle of ['u', 'u1', '']) {
    typeFilter(panel, needle);
  }

  assert.equal(formatCalls - before, 0, 'keystrokes reuse the preformatted timestamps');
  // 'u' keeps the initial all-rows visible set (no remount); 'u1' and
  // clearing it each change the visible set and mount exactly once.
  assert.equal(counts.mounts, 2, 'one replaceChildren mount per visible-set-changing keystroke');
  assert.equal(counts.liveAppends, 0, 'no live appends to the list');
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 20);
  assert.match(
    list.querySelector('.plexiscribe-history-row .plexiscribe-history-label').textContent,
    /^Edits · /,
  );
});

test('empty filter result mounts via one replaceChildren with zero formats', () => {
  installCountingFormatter();
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(3));
  const list = panel.querySelector('.plexiscribe-history-list');
  const counts = countMounts(list);
  const before = formatCalls;

  typeFilter(panel, 'zzz-no-match');

  assert.equal(formatCalls - before, 0);
  assert.equal(counts.mounts, 1, 'the empty state replaces rows in one mount');
  assert.equal(counts.liveAppends, 0);
  assert.equal(list.querySelectorAll('.plexiscribe-history-row').length, 0);
  assert.equal(
    list.querySelector('.plexiscribe-history-empty').textContent,
    'No versions match that filter.',
  );
});

test('preview heading and rename reuse the preformatted version timestamp', () => {
  installCountingFormatter();
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20, 2));
  const list = panel.querySelector('.plexiscribe-history-list');
  const row = list.querySelectorAll('.plexiscribe-history-row')[0];
  const labelBefore = row.querySelector('.plexiscribe-history-label').textContent;

  // Rename: the change handler repaints the label with the timestamp.
  let before = formatCalls;
  const labelInput = row.querySelector('.plexiscribe-history-label-input');
  labelInput.value = 'Checkpoint';
  labelInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(formatCalls - before, 0, 'rename reuses the preformatted timestamp');
  assert.equal(
    row.querySelector('.plexiscribe-history-label').textContent,
    'Checkpoint' + labelBefore.slice('Edits'.length),
  );

  // Preview: only the previewed version's 2 op timestamps format on open;
  // the heading reuses the version timestamp instead of a third format.
  before = formatCalls;
  row.querySelectorAll('.plexiscribe-history-actions button')[0].click();
  assert.equal(formatCalls - before, 2, 'preview formats only its 2 op timestamps');
  const heading = panel.querySelector('.plexiscribe-history-preview-title').textContent;
  assert.equal(heading.startsWith('Edits · '), true);
  assert.equal(heading.includes(' · by u19'), true);
  assert.equal(
    heading.slice('Edits · '.length, heading.indexOf(' · by ')),
    labelBefore.slice('Edits · '.length),
    'heading shows the same formatted version timestamp as the row',
  );
});

test('source keeps one replaceChildren mount and drops per-render formatting', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.equal(src.includes('list.replaceChildren(fragment)'), true);
  assert.equal(src.includes("list.innerHTML = ''"), false);
  assert.equal(src.includes('list.appendChild(fragment)'), false);
  assert.match(
    src,
    /const formattedCreatedAt = versions\.map\(\(version\) => formatTimestamp\(version\.created_at\)\)/,
  );
  assert.equal(src.includes("' · ' + formatTimestamp(version.created_at)"), false,
    'rows no longer re-format the version timestamp per render');
  assert.equal(src.includes('showPreview(version, summary, formattedTime)'), true,
    'the preview reuses the preformatted timestamp from the row');
});
