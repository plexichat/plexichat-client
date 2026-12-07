// Regression for src/js/plexiscript/output-filter.js filterOutput().
//
// BEFORE: filterOutput() called matchesOutputFilter() once per terminal row
// (up to MAX_OUTPUT_ENTRIES). Each call re-ran the SAME filter-only work:
// lowercasing `level` and `trim().toLowerCase()`-ing the query. Typing a
// filter query therefore normalized the identical query string once per row
// on every keystroke.
//
// AFTER: the filter is normalized once per pass into immutable primitive keys
// and those are reused for every row. matchesOutputFilter() (the exported
// standalone API) keeps its exact behavior. These tests use exact operation
// counters (not wall-clock timing) so they stay deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_OUTPUT_ENTRIES,
  filterOutput,
  matchesOutputFilter,
  normalizeLevel,
} from '../../src/js/plexiscript/output-filter.js';

function makeEntries(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ kind: i % 3 ? 'log' : 'error', text: `line ${i} TypeError details` });
  }
  return out;
}

test('filterOutput normalizes the query once per pass, not once per entry', () => {
  const entries = makeEntries(MAX_OUTPUT_ENTRIES);
  const rawQuery = '  TypeError  '; // whitespace forces a real trim()
  const filter = { level: 'all', query: rawQuery };

  const originalTrim = String.prototype.trim;
  let queryTrimCalls = 0;
  String.prototype.trim = function (...args) {
    if (this === rawQuery) queryTrimCalls += 1;
    return originalTrim.apply(this, args);
  };
  try {
    filterOutput(entries, filter);
  } finally {
    String.prototype.trim = originalTrim;
  }

  assert.ok(queryTrimCalls === 1, `query trimmed ${queryTrimCalls} times for ${entries.length} rows`);
});

test('filterOutput results equal per-entry matchesOutputFilter results (no behavior change)', () => {
  const entries = makeEntries(60);
  for (const filter of [
    { level: 'all', query: '' },
    { level: 'error', query: '' },
    { level: 'all', query: 'TYPEERROR' },
    { level: 'error', query: 'type' },
    { level: 'WARN', query: 'line' },
    {},
  ]) {
    const batch = filterOutput(entries, filter);
    const expected = entries.filter((e) => matchesOutputFilter(e, filter));
    assert.ok(JSON.stringify(batch) === JSON.stringify(expected), 'batch matches standalone per-entry filtering');
  }
});

test('reused filter keys never go stale across successive passes', () => {
  const entries = makeEntries(40);
  const first = filterOutput(entries, { level: 'all', query: 'typeerror' });
  const second = filterOutput(entries, { level: 'error', query: '' });
  const third = filterOutput(entries, { level: 'all', query: 'no-such-text-zzz' });
  assert.ok(first.length === 40, 'first query matches every row');
  assert.ok(second.length > 0 && second.every((e) => normalizeLevel(e.kind) === 'error'), 'second pass honors new level');
  assert.ok(third.length === 0, 'third pass honors new query, no cached match leak');
});

test('standalone matchesOutputFilter still normalizes mixed-case level and query', () => {
  const entry = { kind: 'STDERR', text: 'Fatal Typeerror Occurred' };
  assert.ok(matchesOutputFilter(entry, { level: 'ERROR', query: '  typeERROR  ' }) === true);
  assert.ok(matchesOutputFilter(entry, { level: 'error', query: 'missing' }) === false);
  assert.ok(matchesOutputFilter(entry, { level: 'log' }) === false);
  assert.ok(matchesOutputFilter(null, { level: 'all' }) === true);
});

test('level-only filtering still classifies each row by its own kind', () => {
  const entries = makeEntries(30);
  // Per-row kind normalization is required work and must not be hoisted away.
  const errors = filterOutput(entries, { level: 'error' });
  const logs = filterOutput(entries, { level: 'log' });
  assert.ok(errors.length + logs.length === entries.length, 'every row classified by its own kind');
  assert.ok(errors.every((e) => e.kind === 'error'));
  assert.ok(logs.every((e) => e.kind === 'log'));
});
