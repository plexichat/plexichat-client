// State lookups (users, channels, messages) used Array.find/findIndex over
// the whole collection for every inbound event — O(n) each. A Map-backed id
// index makes them O(1) and is refreshed once per state batch, not per event.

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

function seedMessages(n) {
  AppState.messages = { c1: Array.from({ length: n }, (_, i) => ({ id: 'm' + i, content: 'x' })) };
  StateIndex.rebuildStateIndexes();
}

test('message lookups by id are constant-time and correct', () => {
  seedMessages(20000);
  assert.equal(StateIndex.getStateIndexStats().messages, 20000);
  assert.equal(StateIndex.getMessageById('m0').id, 'm0');
  assert.equal(StateIndex.getMessageById('m19999').id, 'm19999');
  assert.equal(StateIndex.getMessageById('missing'), null);
});

test('upsert and remove keep the index and backing arrays in sync', () => {
  AppState.messages = { c1: [] };
  AppState.channels = { s1: [] };
  AppState.members = { s1: [] };
  StateIndex.rebuildStateIndexes();

  StateIndex.upsertChannel('s1', { id: 'c1', name: 'general' });
  StateIndex.upsertChannel('s1', { id: 'c2', name: 'random' });
  assert.equal(StateIndex.getChannelById('c1').name, 'general');
  assert.equal(AppState.channels.s1.length, 2);
  StateIndex.upsertChannel('s1', { id: 'c1', name: 'renamed' });
  assert.equal(StateIndex.getChannelById('c1').name, 'renamed');
  assert.equal(AppState.channels.s1.length, 2, 'replace does not grow the array');

  StateIndex.upsertUser('s1', { user_id: 'u1', username: 'alice' });
  assert.equal(StateIndex.getUserById('u1').username, 'alice');

  StateIndex.upsertMessage('c1', { id: 'm1', content: 'hi' });
  assert.equal(StateIndex.getMessageById('m1').content, 'hi');
  assert.ok(StateIndex.removeMessageById('m1'));
  assert.equal(StateIndex.getMessageById('m1'), null);
  assert.equal(AppState.messages.c1.length, 0);
});

test('the index refreshes after external mutations via a state batch', () => {
  AppState.messages = { c1: [{ id: 'a' }] };
  StateIndex.rebuildStateIndexes();
  // Another module appends directly to the array, then a batch completes.
  AppState.messages.c1.push({ id: 'b' });
  window.StateBatching.beginStateBatch();
  window.StateBatching.markStateDirty('channel:c1');
  window.StateBatching.endStateBatch();
  assert.equal(StateIndex.getMessageById('b').id, 'b', 'lazy rebuild picks up new rows');
});

test('indexed lookup cost is far below a linear scan at scale', (t) => {
  const n = 4000;
  seedMessages(n);
  const rows = AppState.messages.c1;
  const id = 'm' + (n - 1);
  let h = process.hrtime.bigint();
  for (let i = 0; i < 2000; i++) StateIndex.getMessageById(id);
  const indexedMs = Number(process.hrtime.bigint() - h) / 1e6;
  h = process.hrtime.bigint();
  for (let i = 0; i < 2000; i++) rows.find((m) => m.id === id);
  const linearMs = Number(process.hrtime.bigint() - h) / 1e6;
  t.diagnostic(`indexed ${indexedMs.toFixed(1)}ms vs linear ${linearMs.toFixed(1)}ms`);
  assert.ok(indexedMs < linearMs / 5,
    `indexed (${indexedMs.toFixed(1)}ms) should beat linear scan (${linearMs.toFixed(1)}ms)`);
});
