// Appending a stream of new entities must stay O(n). EntityIndex.upsert used
// to run Array.findIndex() over the whole container bucket for every brand-new
// id, even though the id index had already proved the id was absent -- so a
// burst of N new messages cost O(N^2) id reads. A counting id getter pins the
// linear bound as a scalar, without timing-based assertions.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/state.js');
const { AppState } = window;
const StateIndex = window.StateIndex;

function countingEntity(id, counter) {
  const entity = { content: 'x' };
  Object.defineProperty(entity, 'id', {
    enumerable: true,
    get() {
      counter.reads += 1;
      return id;
    },
  });
  return entity;
}

test('upserting new ids appends without rescanning the bucket', () => {
  const n = 500;
  const counter = { reads: 0 };
  AppState.messages = { c1: [] };
  StateIndex.rebuildStateIndexes();

  for (let i = 0; i < n; i += 1) {
    StateIndex.upsertMessage('c1', countingEntity(`m${i}`, counter));
  }

  assert.equal(AppState.messages.c1.length, n, 'every entity is stored once');
  assert.equal(StateIndex.getStateIndexStats().messages, n);
  // One id read per append. A per-append bucket rescan costs n(n+1)/2 reads
  // (125250 for n=500), so a linear bound fails loudly if the scan returns.
  assert.ok(counter.reads <= n * 2,
    `expected at most ${n * 2} id reads, saw ${counter.reads}`);
});

test('an already-indexed id still replaces in place', () => {
  AppState.messages = { c1: [] };
  StateIndex.rebuildStateIndexes();

  StateIndex.upsertMessage('c1', { id: 'm1', content: 'first' });
  StateIndex.upsertMessage('c1', { id: 'm1', content: 'second' });

  assert.equal(AppState.messages.c1.length, 1, 'replace does not grow the bucket');
  assert.equal(StateIndex.getMessageById('m1').content, 'second');
});
