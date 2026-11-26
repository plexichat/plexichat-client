/**
 * Regression + perf guard for PlexiScribe revision-history grouping.
 *
 * `groupHistoryOps` used to sort with
 *   `sort((a, b) => timestampOf(a) - timestampOf(b))`
 * and then call `timestampOf(entry)` again in the grouping loop. `timestampOf`
 * unwraps `entry.op` and coerces `created_at`, so the old path normalized every
 * op O(n log n) times on each history load. The decorated helper normalizes
 * once per op into a temporary per-call array (no shared cache, no in-place
 * reorder of the caller's op log), and reuses that pinned value in the loop.
 */
/* global process */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  groupHistoryOps,
  MAX_HISTORY_OPS,
  MAX_HISTORY_VERSIONS,
} from '../../src/js/plexiscribe/history-versions.js';

const BUCKET_MS = 5 * 60 * 1000;

// Local copy of the old (private) normalizer. `counter` lets the tests count
// how many times normalization runs on the pre-fix code path.
function timestampOf(entry, counter) {
  if (counter) counter.calls += 1;
  const op = (entry && entry.op) || entry || {};
  const raw = (entry && entry.created_at) != null ? entry.created_at : op.created_at;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Byte-for-byte reference of the pre-fix groupHistoryOps, used both as the
// expected output and as the timed "before" path.
function oldGroupHistoryOps(ops, counter) {
  const versions = [];
  let current = null;
  const sorted = (Array.isArray(ops) ? ops : [])
    .slice()
    .sort((a, b) => timestampOf(a, counter) - timestampOf(b, counter))
    .slice(-MAX_HISTORY_OPS);
  sorted.forEach((entry) => {
    const op = (entry && entry.op) || entry || {};
    const ts = timestampOf(entry, counter);
    const actor = (entry && entry.actor_id != null) ? String(entry.actor_id).slice(0, 128)
      : (op.actor_id != null ? String(op.actor_id).slice(0, 128) : 'unknown');
    const bucket = Math.floor(ts / BUCKET_MS);
    const snapshot = op.op_type === 'replace_all' && typeof op.fullContent === 'string'
      ? op.fullContent
      : null;
    if (snapshot || !current || current.actor !== actor || current.bucket !== bucket) {
      current = {
        id: 'version-' + (versions.length + 1),
        label: snapshot ? 'Saved revision' : 'Edits',
        created_at: ts,
        actor,
        bucket,
        ops: [],
        snapshot,
      };
      versions.push(current);
    }
    current.ops.push(entry);
    if (snapshot) current = null;
  });
  return versions.reverse().slice(0, MAX_HISTORY_VERSIONS);
}

function makeOps(n) {
  return Array.from({ length: n }, (_, i) => {
    const ts = ((i * 7919) % n) + 1;
    return {
      id: i,
      created_at: i % 3 === 0 ? String(ts) : ts,
      actor_id: 'u' + (i % 7),
      op: {
        op_type: i % 13 === 0 ? 'replace_all' : 'edit',
        fullContent: i % 13 === 0 ? 'doc-' + i : undefined,
      },
    };
  });
}

test('grouping is identical to the old comparator and leaves the caller array untouched', () => {
  const ops = makeOps(400);
  const originalOrder = ops.map((entry) => entry.id);
  const actual = groupHistoryOps(ops);
  assert.deepEqual(actual, oldGroupHistoryOps(ops), 'same versions, order and rows');
  assert.deepEqual(ops.map((entry) => entry.id), originalOrder, 'source op log untouched');
  assert.notEqual(actual, ops, 'a new versions array is returned');
});

test('normalizes each op exactly once, not O(n log n) times', () => {
  const ops = makeOps(512);
  let calls = 0;
  groupHistoryOps(ops, (entry) => { calls += 1; return timestampOf(entry); });
  assert.equal(calls, ops.length,
    `expected ${ops.length} normalizations, got ${calls}`);

  const before = { calls: 0 };
  oldGroupHistoryOps(ops, before);
  assert.ok(before.calls > calls * 4,
    `pre-fix normalizations (${before.calls}) should far exceed decorated (${calls})`);
});

test('no cross-call cache: a reused op re-sorts with its new timestamp', () => {
  const shared = { id: 'shared', created_at: 0, actor_id: 'a', op: { op_type: 'edit' } };
  const high = { id: 'high', created_at: 9 * BUCKET_MS, actor_id: 'b', op: { op_type: 'edit' } };
  const first = groupHistoryOps([shared, high]).map((v) => v.ops[0].id);
  assert.ok(first[0] === 'high' && first[1] === 'shared',
    'newest-first from the first call');

  shared.created_at = 10 * BUCKET_MS;
  const second = groupHistoryOps([shared, high]);
  assert.ok(second[0].ops[0].id === 'shared' && second[1].ops[0].id === 'high',
    'same object identity, different value -> different order (no stale memo)');
  assert.ok(second[0].created_at === 10 * BUCKET_MS,
    'the pinned timestamp is reused for version.created_at');
});

test('before/after: decoration removes redundant normalization work', (t) => {
  const ops = makeOps(2000);

  // Time the natural (uninstrumented) implementations so neither path pays for
  // a counting wrapper. Normalization counts are collected in separate passes.
  let h = process.hrtime.bigint();
  const before = oldGroupHistoryOps(ops);
  const beforeMs = Number(process.hrtime.bigint() - h) / 1e6;

  h = process.hrtime.bigint();
  const after = groupHistoryOps(ops);
  const afterMs = Number(process.hrtime.bigint() - h) / 1e6;

  const beforeCounter = { calls: 0 };
  oldGroupHistoryOps(ops, beforeCounter);
  let afterCalls = 0;
  groupHistoryOps(ops, (entry) => { afterCalls += 1; return timestampOf(entry); });

  t.diagnostic(`history grouping (n=${ops.length}): before ${beforeCounter.calls} normalizations / ${beforeMs.toFixed(2)}ms, `
    + `after ${afterCalls} normalizations / ${afterMs.toFixed(2)}ms`);
  assert.ok(afterCalls === ops.length, 'one normalization per op after the fix');
  assert.ok(beforeCounter.calls > afterCalls * 8,
    `pre-fix normalizations (${beforeCounter.calls}) vastly exceed decorated (${afterCalls})`);
  assert.deepEqual(after, before, 'same output as before');
});
