// Sandboxed PlexiScript programs stream console output line by line into
// state.terminalEntries, and each append rebuilds the whole terminal DOM list.
// An unbounded buffer let a program that logged in a loop exhaust memory and
// freeze the main thread. The buffer is now a bounded ring of recent entries.
import test from 'node:test';
import assert from 'node:assert/strict';

import { appendOutputEntry, MAX_OUTPUT_ENTRIES, filterOutput } from '../../src/js/plexiscript/output-filter.js';

test('appendOutputEntry keeps at most MAX_OUTPUT_ENTRIES newest entries', () => {
  let entries = [];
  for (let i = 0; i < MAX_OUTPUT_ENTRIES + 50; i++) {
    entries = appendOutputEntry(entries, 'line-' + i, 'log');
  }
  assert.equal(entries.length, MAX_OUTPUT_ENTRIES);
  assert.equal(entries[0].text, 'line-50');
  assert.equal(entries[entries.length - 1].text, 'line-' + (MAX_OUTPUT_ENTRIES + 49));
});

test('appendOutputEntry never mutates the input array', () => {
  const original = [{ text: 'a', kind: 'log' }];
  const next = appendOutputEntry(original, 'b', 'error');
  assert.equal(original.length, 1);
  assert.equal(next.length, 2);
  assert.deepEqual(next[1], { text: 'b', kind: 'error' });
});

test('appendOutputEntry clamps the limit and tolerates corrupt input', () => {
  const clamped = appendOutputEntry(null, 42, null, 100000);
  assert.equal(clamped.length, 1);
  assert.deepEqual(clamped[0], { text: '42', kind: 'log' });

  let entries = [];
  for (let i = 0; i < 10; i++) entries = appendOutputEntry(entries, 'x' + i, 'log', 3);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((e) => e.text), ['x7', 'x8', 'x9']);
});

test('filtering still works against the bounded buffer', () => {
  let entries = [];
  for (let i = 0; i < 20; i++) entries = appendOutputEntry(entries, 'msg ' + i, i % 2 ? 'error' : 'log');
  const errors = filterOutput(entries, { level: 'error' });
  assert.ok(errors.length > 0);
  assert.ok(errors.every((e) => e.kind === 'error'));
  assert.ok(filterOutput(entries, { level: 'all', query: 'msg 19' }).length >= 1);
});
