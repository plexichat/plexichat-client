import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
  groupHistoryOps, summarizeVersion, labelOf,
  MAX_HISTORY_OPS, MAX_HISTORY_VERSIONS, MAX_OP_TYPES,
  MAX_SUMMARY_LENGTH, MAX_LABEL_LENGTH, MAX_HISTORY_LABELS,
} = await import('../../src/js/plexiscribe/history-versions.js');
const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

// A hostile/compromised getArtifactOps() response: every op is a snapshot, so
// without bounds each one becomes a version and a DOM row in the history panel.
function snapshotOps(count) {
  return Array.from({ length: count }, (_, i) => ({
    seq: i + 1,
    created_at: i * 1000 + 1,
    actor_id: 'u' + (i % 5),
    op: { op_type: 'replace_all', fullContent: '<p>doc ' + i + '</p>' },
  }));
}

test('groupHistoryOps bounds op intake and version count, keeping the newest', () => {
  const versions = groupHistoryOps(snapshotOps(MAX_HISTORY_OPS + 500));
  assert.equal(versions.length, MAX_HISTORY_VERSIONS);
  // The retained window is the last MAX_HISTORY_OPS ops, so the first (newest)
  // version must be the final op of the log, not an early one.
  const lastTs = (MAX_HISTORY_OPS + 500 - 1) * 1000 + 1;
  assert.equal(versions[0].created_at, lastTs);
  assert.ok(versions.every((v) => v.created_at <= lastTs));
});

test('summarizeVersion bounds distinct op types, type length and summary size', () => {
  const ops = [];
  for (let i = 0; i < 200; i++) ops.push({ op: { op_type: 'type-' + i } });
  ops.push({ op: { op_type: '__proto__' } });
  ops.push({ op: { op_type: 'x'.repeat(500) } });

  const summary = summarizeVersion({ ops });
  assert.ok(summary.length <= MAX_SUMMARY_LENGTH + 1, 'summary is length-bounded');
  assert.ok((summary.match(/type-/g) || []).length <= MAX_OP_TYPES, 'distinct types are bounded');
  assert.ok(!summary.includes('x'.repeat(100)), 'long op_type strings are truncated');
  // A plain {} counts map with inherited keys would be a pollution vector.
  assert.equal(Object.keys(Object.prototype).length, 0);
});

test('labelOf ignores inherited keys and clamps poisoned labels', () => {
  const version = { created_at: 1000, actor: 'u1', label: 'Edits' };
  // Inherited Object.prototype keys must never become stored labels.
  assert.equal(labelOf(version, { toString: 'evil', constructor: 'evil' }), 'Edits');
  const long = labelOf(version, { '1000:u1': 'x'.repeat(500) });
  assert.equal(long.length, MAX_LABEL_LENGTH);
});

test('history labels use a null-prototype map and a bounded entry count', () => {
  document.body.innerHTML = '';
  const state = { artifactId: 'a1', historyLabels: Object.create(null) };
  for (let i = 0; i < MAX_HISTORY_LABELS; i++) state.historyLabels['k' + i] = 'taken';

  const ui = createHistoryUi({ state, restoreDocument() {} });
  const panel = ui.renderHistoryPanel(snapshotOps(1));
  assert.equal(Object.getPrototypeOf(state.historyLabels), null);

  const input = panel.querySelector('.plexiscribe-history-label-input');
  input.value = 'Should be refused';
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(Object.keys(state.historyLabels).length, MAX_HISTORY_LABELS);
  assert.ok(!Object.values(state.historyLabels).includes('Should be refused'));
});
