import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// server-ui.js installs several `window.*` bridges at import time; provide a
// DOM before importing it so those top-level assignments behave as in browser.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
  markServerActivity,
  clearServerActivity,
  serverActivity,
  SERVER_ACTIVITY_CACHE_CAP,
} = await import('../../src/js/modules/servers/server-ui.js');

test('a gateway flood of distinct server ids cannot grow the activity map without bound', () => {
  clearServerActivity();

  // More unique ids than any legitimate roster could contain — this is the
  // shape of a hostile MESSAGE_CREATE stream with random server_id values.
  const flood = SERVER_ACTIVITY_CACHE_CAP + 64;
  for (let i = 0; i < flood; i += 1) {
    markServerActivity(`remote-server-${i}`, true);
  }

  assert.ok(serverActivity.size === SERVER_ACTIVITY_CACHE_CAP,
    'the activity map must stop growing at the cap');
  assert.ok(!serverActivity.has('remote-server-0'),
    'the oldest inserted id must be evicted');
  assert.ok(serverActivity.has(`remote-server-${flood - 1}`),
    'the most recently marked id must be retained');
});

test('re-marking an active server refreshes recency (LRU) instead of evicting it', () => {
  clearServerActivity();
  for (let i = 0; i < SERVER_ACTIVITY_CACHE_CAP; i += 1) {
    markServerActivity(`srv-${i}`, true);
  }

  // Touch the oldest entry: it becomes the most recently used.
  markServerActivity('srv-0', true);
  // A fresh id arriving at the cap must now evict the new oldest (srv-1).
  markServerActivity('srv-new', true);

  assert.ok(serverActivity.has('srv-0'),
    'a recently re-marked server must survive eviction');
  assert.ok(!serverActivity.has('srv-1'),
    'the least recently used server must be evicted');
  assert.ok(serverActivity.has('srv-new'),
    'the new server must be present after eviction');
  assert.ok(serverActivity.size === SERVER_ACTIVITY_CACHE_CAP,
    'LRU eviction must keep the map exactly at the cap');
});

test('numeric and string forms of one gateway id collapse to a single entry', () => {
  clearServerActivity();
  markServerActivity(12345, true);
  markServerActivity('12345', true);

  assert.ok(serverActivity.size === 1,
    'a snowflake id must occupy one slot regardless of its JS type');
  assert.ok(serverActivity.has('12345'),
    'the normalized string key must be present');
});

test('clearing activity drops every marker so one account cannot inherit another\'s dots', () => {
  clearServerActivity();
  markServerActivity('user-a-server', true);
  markServerActivity('user-a-other-server', true);
  assert.ok(serverActivity.size > 0, 'setup must populate the map');

  // The account-switch seam calls this before the next identity loads.
  clearServerActivity();

  assert.ok(serverActivity.size === 0,
    'the account-switch clear must leave no markers behind');
  assert.ok(!serverActivity.has('user-a-server'),
    'the previous account\'s server id must be gone');
});

test('deactivating a server removes only its own marker', () => {
  clearServerActivity();
  markServerActivity('keep-me', true);
  markServerActivity('remove-me', true);
  markServerActivity('remove-me', false);

  assert.ok(serverActivity.has('keep-me'), 'unrelated markers must survive');
  assert.ok(!serverActivity.has('remove-me'), 'the deactivated marker must be removed');
});
