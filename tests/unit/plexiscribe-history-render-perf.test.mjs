// Regression tests for the bounded history-panel render work in
// src/js/plexiscribe/history-ui.js.
//
// BEFORE: renderList() ran on every keystroke of the version filter and called
// summarizeVersion() twice per visible version — once in the filter predicate
// and once for the row's actor text. summarizeVersion() walks every op in the
// version, so a log of N ops cost O(N) fresh work per keystroke even though the
// version set and its ops never changed. Every row timestamp (and every op in
// the preview) also called Date.prototype.toLocaleString(), which constructs a
// fresh Intl.DateTimeFormat on each call.
//
// AFTER: each summary is derived once when the panel is built (the panel is
// closed and rebuilt for every new op log, so no summary can outlive its ops),
// and timestamps reuse the shared bounded Intl formatter cache from ui/format.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');
const { clearDateFormatterCache } = await import('../../src/js/ui/format.js');

function makeState() {
  return { artifactId: 'a1', historyLabels: Object.create(null) };
}
function makeUi(state = makeState()) {
  return createHistoryUi({ state, restoreDocument() {} });
}

// The `op_type` of every op is a getter that counts how many times a
// summarization pass walks it. groupHistoryOps() reads each op's type once
// while building versions, and each summarizeVersion() call reads it once.
// That gives an exact, deterministic proxy for summary work without having to
// monkeypatch an ESM export binding.
let opTypeReads = 0;
function instrumentedOps(versionCount, opsPerVersion) {
  const ops = [];
  let seq = 0;
  for (let v = 0; v < versionCount; v++) {
    for (let k = 0; k < opsPerVersion; k++) {
      ops.push({
        seq: ++seq,
        created_at: 1700000000000 + v * 600000 + k,
        actor_id: 'u' + v,
        op: {
          get op_type() {
            opTypeReads += 1;
            return 'edit';
          },
        },
      });
    }
  }
  return ops;
}

test.beforeEach(() => {
  opTypeReads = 0;
  clearDateFormatterCache();
});

test('a filter keystroke re-derives zero version summaries', () => {
  const versionCount = 20;
  const opsPerVersion = 25;
  const totalOps = versionCount * opsPerVersion;
  const ops = instrumentedOps(versionCount, opsPerVersion);

  const panel = makeUi().renderHistoryPanel(ops);
  assert.equal(
    panel.querySelectorAll('.plexiscribe-history-row').length,
    versionCount,
    'every version still gets a row',
  );
  // One pass to group the ops, one pass per version to precompute its summary.
  const afterBuild = opTypeReads;
  assert.equal(afterBuild, 2 * totalOps);

  // BEFORE this fix, this input event triggered two more full passes (filter
  // predicate + row text) = +2*totalOps getter reads. AFTER, the summaries are
  // reused and the keystroke does no op traversal at all.
  const input = panel.querySelector('.plexiscribe-history-filter');
  input.value = 'u'; // matches every version's actor id ("u0", "u1", ...)
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(
    opTypeReads - afterBuild,
    0,
    'filtering reuses the summaries computed when the panel was built',
  );
  assert.equal(
    panel.querySelectorAll('.plexiscribe-history-row').length,
    versionCount,
    'the matching row set is unchanged',
  );

  // Several more keystrokes must stay flat too.
  for (const needle of ['u0', 'edits', 'u1', '']) {
    input.value = needle;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  assert.equal(opTypeReads, afterBuild, 'repeated filtering never re-walks the ops');
});

test('a new op log rebuilds summaries instead of serving stale ones', () => {
  const first = instrumentedOps(3, 4);
  const ui = makeUi();
  const panel = ui.renderHistoryPanel(first);
  const firstText = panel.querySelector('.plexiscribe-history-actor').textContent;
  assert.match(firstText, /4 edit/);

  // Rendering a fresh log closes the old panel and recomputes every summary.
  const second = instrumentedOps(2, 9);
  const panel2 = ui.renderHistoryPanel(second);
  assert.equal(panel.parentNode, null, 'the old panel was removed');
  assert.match(panel2.querySelector('.plexiscribe-history-actor').textContent, /9 edit/);
});

test('formatTimestamp reuses one bounded formatter and keeps byte-identical output', () => {
  const ts = 1700000000123;
  const expected = new Date(ts).toLocaleString();

  const RealDateTimeFormat = Intl.DateTimeFormat;
  let constructed = 0;
  globalThis.Intl.DateTimeFormat = class extends RealDateTimeFormat {
    constructor(...args) {
      super(...args);
      constructed += 1;
    }
  };
  try {
    const ui = makeUi();
    assert.equal(ui.formatTimestamp(ts), expected, 'first call matches toLocaleString()');
    assert.equal(ui.formatTimestamp(ts), expected, 'repeat call matches');
    assert.equal(constructed, 1, 'the shared formatter was built once, not per call');

    for (let i = 0; i < 50; i++) ui.formatTimestamp(ts + i);
    assert.equal(constructed, 1, 'many distinct timestamps still use the one formatter');

    assert.equal(ui.formatTimestamp('not a number'), '');
    assert.equal(ui.formatTimestamp(0), '');
    assert.equal(ui.formatTimestamp(-5), '');
    assert.equal(constructed, 1, 'invalid timestamps do not build a formatter');
  } finally {
    globalThis.Intl.DateTimeFormat = RealDateTimeFormat;
    clearDateFormatterCache();
  }
});

test('the render path no longer derives summaries inside renderList', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /const summaries = versions\.map\(\(version\) => summarizeVersion\(version\)\)/);
  assert.doesNotMatch(src, /summarizeVersion\(v\)/, 'the filter predicate no longer re-summarizes');
  assert.match(src, /getDateTimeFormatter\(HISTORY_TIME_FORMAT_KIND, HISTORY_TIME_FORMAT_OPTIONS\)/);
  assert.doesNotMatch(src, /new Date\(num\)\.toLocaleString\(\)/, 'the per-call formatter is gone');
});
