// Per-channel composer drafts: the shell shares one textarea across channels,
// so text typed in one channel must survive navigating away and coming back,
// must be cleared once the message is actually sent, and must never be restored
// into a different channel or a different account.
//
// Plain object stubs only — no happy-dom, no DOM deep-diff.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(String(key), String(value)); },
  removeItem: (key) => { store.delete(String(key)); },
};

const state = { currentUser: { id: 'user-1' } };
globalThis.AppState = state;
globalThis.window = { AppState: state };

const {
  saveDraft,
  loadDraft,
  clearDraft,
  swapDraft,
  clearAllDrafts,
  MAX_DRAFT_LENGTH,
} = await import('../../src/js/app/composer-drafts.js');

beforeEach(() => {
  state.currentUser = { id: 'user-1' };
  clearAllDrafts();
});

test('a channel draft round-trips, including whitespace and newlines', () => {
  const text = '  two lines\n  and trailing spaces  ';
  saveDraft('channel-a', text);
  assert.equal(loadDraft('channel-a'), text, 'draft text is preserved verbatim');
  assert.equal(store.size, 1, 'draft is persisted to storage, not just memory');
});

test('drafts are isolated per channel', () => {
  saveDraft('channel-a', 'draft for A');
  saveDraft('channel-b', 'draft for B');
  assert.equal(loadDraft('channel-a'), 'draft for A');
  assert.equal(loadDraft('channel-b'), 'draft for B');
  assert.equal(loadDraft('channel-c'), '', 'an unvisited channel starts empty');
});

test('drafts are isolated per account', () => {
  saveDraft('shared-channel-id', 'alice draft');

  state.currentUser = { id: 'user-2' };
  assert.equal(loadDraft('shared-channel-id'), '', 'a second account inherits nothing');
  saveDraft('shared-channel-id', 'bob draft');

  state.currentUser = { id: 'user-1' };
  assert.equal(loadDraft('shared-channel-id'), 'alice draft', 'alice gets her draft back');
});

test('navigation captures the outgoing text and restores the incoming draft', () => {
  // User is mid-typing in A and switches to B. A's text is still in the box.
  const forB = swapDraft('channel-a', 'half typed in A', 'channel-b');
  assert.equal(forB, '', 'B has no draft, so no text leaks in from A');
  assert.equal(loadDraft('channel-a'), 'half typed in A', 'A was saved on the way out');

  // User types in B, then returns to A.
  saveDraft('channel-b', 'half typed in B');
  const forA = swapDraft('channel-b', 'half typed in B', 'channel-a');
  assert.equal(forA, 'half typed in A', 'A is restored from its own draft');
});

test('clearing a sent draft does not disturb other channels', () => {
  saveDraft('channel-a', 'sent text');
  saveDraft('channel-b', 'still composing');
  clearDraft('channel-a');
  assert.equal(loadDraft('channel-a'), '', 'sent draft is gone');
  assert.equal(loadDraft('channel-b'), 'still composing', 'other draft survives');
});

test('drafts survive a reload through persisted storage', async () => {
  saveDraft('channel-a', ' survive a reload');
  const reloaded = await import('../../src/js/app/composer-drafts.js?reload=persisted');
  assert.equal(reloaded.loadDraft('channel-a'), ' survive a reload');
});

test('an oversized draft is truncated to the bound', () => {
  const long = 'x'.repeat(MAX_DRAFT_LENGTH + 50);
  saveDraft('channel-a', long);
  assert.equal(loadDraft('channel-a').length, MAX_DRAFT_LENGTH);
});

test('a prototype-shaped channel id cannot reparent the store', () => {
  saveDraft('__proto__', 'unsafe');
  assert.equal(loadDraft('__proto__'), 'unsafe', 'the draft is retrievable');
  assert.equal({}.unsafe, undefined, 'Object.prototype is untouched');
});

test('clearing all drafts wipes every account scope', () => {
  saveDraft('channel-a', 'alice');
  state.currentUser = { id: 'user-2' };
  saveDraft('channel-a', 'bob');
  clearAllDrafts();
  state.currentUser = { id: 'user-1' };
  assert.equal(loadDraft('channel-a'), '');
  state.currentUser = { id: 'user-2' };
  assert.equal(loadDraft('channel-a'), '');
});

// --- Wiring: the save/restore/clear seams must actually be called ---------
const composer = fs.readFileSync(
  new URL('../../src/js/app/listeners-composer.js', import.meta.url),
  'utf8',
);
const channels = fs.readFileSync(
  new URL('../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url),
  'utf8',
);

test('the composer persists on input and clears only after a successful send', () => {
  assert.match(composer, /persistCurrentDraft\(\);/);
  assert.match(composer, /saveDraft\(currentDraftChannelId\(\), messageInput\?\.value/);
  assert.match(composer, /clearDraft\(sendDraftChannelId\)/);
  // Every success path clears; the === null guards still return before it.
  assert.equal(
    (composer.match(/clearDraft\(sendDraftChannelId\)/g) || []).length,
    4,
    'notes, edit, attachment and plain sends each clear the draft',
  );
});

test('selectChannel swaps drafts around the shared textarea', () => {
  assert.match(channels, /swapDraft\(oldChannelId, composerEl\?\.value \?\? '', channelId\)/);
  assert.match(channels, /composerEl\.value = incomingDraft;/);
  // An edit buffer from the outgoing channel must not follow the text over.
  assert.match(channels, /delete composerEl\.dataset\.editId;/);
});
