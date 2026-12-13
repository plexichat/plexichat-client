// Perf regression for the per-op timestamps in the PlexiScribe history
// preview (src/js/plexiscribe/history-ui.js showPreview).
//
// The version timestamp is formatted once per panel and reused by the
// row, the rename handler, and the preview heading, but the per-op
// timestamps were formatted on EVERY preview open -- including
// re-opening a version that was already previewed in this panel
// (preview A, preview B, preview A again). Op timestamps are a pure
// function of the fixed entry.created_at values for the panel's
// lifetime, so they are now formatted lazily on a version's first
// preview and cached (WeakMap keyed by the version object) for
// subsequent opens. Versions never previewed still pay nothing.
//
// A preview with 10 ops drops from 10 Intl format() calls per open
// to 10 on the first open and zero on every re-open. Operation
// counts are the primary assertions (deterministic); all checks are
// scalar/attribute only -- no DOM deep-diff.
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

// Alice: 10 ops inside one 5-minute bucket -> one version.
// Bob: 2 later ops -> a second, newer version. Rows are newest-first,
// so row 0 is Bob and row 1 is Alice.
function makeOps() {
  const ops = [];
  let seq = 0;
  for (let k = 0; k < 10; k++) {
    ops.push({
      seq: ++seq,
      created_at: 1700000000000 + k * 1000,
      actor_id: 'alice',
      op: { op_type: 'edit' },
    });
  }
  for (let k = 0; k < 2; k++) {
    ops.push({
      seq: ++seq,
      created_at: 1700001000000 + k * 1000,
      actor_id: 'bob',
      op: { op_type: 'edit' },
    });
  }
  return ops;
}

function previewButton(panel, rowIndex) {
  const row = panel.querySelectorAll('.plexiscribe-history-row')[rowIndex];
  return row.querySelectorAll('.plexiscribe-history-actions button')[0];
}

function opTexts(panel) {
  return [...panel.querySelectorAll('.plexiscribe-history-preview-ops li')]
    .map((li) => li.textContent)
    .join('|');
}

test('re-opening a previewed version formats zero op timestamps', () => {
  installCountingFormatter();
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps());
  assert.equal(panel.querySelectorAll('.plexiscribe-history-row').length, 2);
  // One format per version, paid once when the panel is built.
  assert.equal(formatCalls, 2, 'each version timestamp formats once at build');

  // First preview of Alice's version: its 10 op timestamps format once.
  let before = formatCalls;
  previewButton(panel, 1).click();
  assert.equal(formatCalls - before, 10, 'first preview formats the 10 op timestamps');
  const firstOps = opTexts(panel);
  assert.equal(panel.querySelectorAll('.plexiscribe-history-preview-ops li').length, 10);
  assert.match(firstOps, /edit · user alice · /);

  // Previewing a different version formats only that version's ops.
  before = formatCalls;
  previewButton(panel, 0).click();
  assert.equal(formatCalls - before, 2, 'bob first preview formats his 2 op timestamps');

  // Re-opening Alice's version reuses her cached op timestamps.
  before = formatCalls;
  previewButton(panel, 1).click();
  assert.equal(formatCalls - before, 0,
    're-open reuses the cached op timestamps instead of re-formatting them');
  assert.equal(opTexts(panel), firstOps, 'op rows render identical text from the cache');

  // And a second re-open is still free.
  before = formatCalls;
  previewButton(panel, 1).click();
  assert.equal(formatCalls - before, 0, 'every later re-open stays at zero formats');
  assert.equal(opTexts(panel), firstOps);
});

test('source caches op timestamps lazily per version instead of formatting per open', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /const formattedOpTimes = new WeakMap\(\)/,
    'op timestamps are cached per version object for the panel lifetime');
  assert.equal(src.includes('formattedOpTimes.get(version)'), true,
    'showPreview reads the per-version cache');
  assert.equal(src.includes('formattedOpTimes.set(version, opTimes)'), true,
    'showPreview populates the cache on first preview');
  assert.equal(
    src.includes("(formatTimestamp(entry.created_at) || 'recent')"),
    false,
    'the preview loop no longer formats each op timestamp on every open',
  );
});
