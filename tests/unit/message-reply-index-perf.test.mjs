// Regression guard for reply-reference resolution on the message render path.
//
// Every message row with `reply_to_id` used to run a linear `.find()` over the
// whole channel array to locate the message being replied to. In a busy
// channel that is O(replies x messages) per repaint. The renderer now builds
// one id->message index per render pass and resolves each reference in O(1).
//
// These tests pin three things:
//   * the index produces byte-identical markup to the original lookup (the
//     escaping / reply-button guards are untouched);
//   * a reply-heavy repaint performs a bounded number of linear finds with the
//     index versus one per reply without it (before/after);
//   * rebuilding the index from current state on every render never serves a
//     stale reply preview after an edit (no cross-message contamination).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const escapeHtml = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeHtml;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeHtml;
window.loadAvatarByUserId = () => {};

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = window.MessageRenderer;

const CHANNEL = 'reply-perf-chan';

function makeState(messages) {
  const state = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: messages },
    lastRead: {},
    messagingSettings: { compact_messages_enabled: false, read_receipts_enabled: true },
  };
  globalThis.AppState = state;
  window.AppState = state;
  return state;
}

// Count Array.prototype.find calls (the legacy reply lookup) for the duration
// of `fn`, then restore the original implementation even on a throw.
function countFinds(fn) {
  const original = Array.prototype.find;
  let calls = 0;
  Array.prototype.find = function (...args) {
    calls += 1;
    return original.apply(this, args);
  };
  try {
    const result = fn();
    return { result, calls };
  } finally {
    Array.prototype.find = original;
  }
}

// A channel where most messages are replies to earlier ones. The reply target
// is deliberately the LAST message in the array so a linear `.find()` pays the
// full O(n) cost for every reference.
function makeReplyHeavyMessages(count) {
  const messages = Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    channel_id: CHANNEL,
    author_id: i % 2 ? 'user-1' : 'user-2',
    author_username: i % 2 ? 'me' : 'ana',
    content: `body ${i}`,
    created_at: 1700000000000 + i * 60000,
  }));
  for (let i = 1; i < count; i += 1) {
    messages[i].reply_to_id = 'm0';
  }
  return messages;
}

test('indexed reply lookup is byte-identical to the original linear lookup', () => {
  const messages = makeReplyHeavyMessages(8);
  makeState(messages);
  const reply = messages[7];
  const index = { channelId: CHANNEL, byId: new Map(messages.map((m) => [String(m.id), m])) };

  const before = MessageRenderer.createMessageHTML(reply, false);
  const after = MessageRenderer.createMessageHTML(reply, false, index);

  assert.equal(after, before, 'indexed markup must equal the original markup byte for byte');
  assert.match(after, /class="message-reply-ref"/);
  assert.match(after, /reply-preview/, 'reply preview is still rendered');
  assert.match(after, /body 0/, 'the original message preview survives the lookup change');
  assert.doesNotMatch(after, /<script|onerror=/);
});

test('one index replaces one linear scan per reply (before/after)', () => {
  const count = 400;
  const messages = makeReplyHeavyMessages(count);
  makeState(messages);
  const index = { channelId: CHANNEL, byId: new Map(messages.map((m) => [String(m.id), m])) };

  const legacy = countFinds(() => messages.map((m) => MessageRenderer.createMessageHTML(m)).join(''));
  const indexed = countFinds(() => messages.map((m) => MessageRenderer.createMessageHTML(m, false, index)).join(''));

  assert.equal(indexed.result, legacy.result, 'same markup through both paths');
  // Before: one `.find()` per reply reference (count - 1 here).
  assert.ok(legacy.calls >= count - 1,
    `legacy path should scan once per reply reference, saw ${legacy.calls}`);
  // After: zero linear finds — every reference is an O(1) Map lookup.
  assert.equal(indexed.calls, 0,
    `indexed path should perform no linear reply scans, saw ${indexed.calls}`);
});

test('the production full-conversation render uses the index too', () => {
  const count = 300;
  const messages = makeReplyHeavyMessages(count);
  makeState(messages);
  document.body.innerHTML = '<div id="messages-list"></div>';
  MessageRenderer._lastRenderTime = 0;

  const { calls } = countFinds(() => MessageRenderer.renderFullConversation(CHANNEL, {}));

  assert.equal(calls, 0, `renderFullConversation should not linear-scan for replies, saw ${calls}`);
  const list = document.getElementById('messages-list');
  assert.equal(list.querySelectorAll('.message-reply-ref').length, count - 1,
    'every reply still renders its reference button through the production path');
});

test('rebuilding the index never serves a stale reply preview', () => {
  const messages = makeReplyHeavyMessages(6);
  makeState(messages);
  const reply = messages[5];
  let index = { channelId: CHANNEL, byId: new Map(messages.map((m) => [String(m.id), m])) };
  assert.match(MessageRenderer.createMessageHTML(reply, false, index), /body 0/);

  // In-place edit of the target message: a fresh index must pick up new content.
  messages[0].content = 'EDITED TARGET';
  index = { channelId: CHANNEL, byId: new Map(messages.map((m) => [String(m.id), m])) };
  const edited = MessageRenderer.createMessageHTML(reply, false, index);
  assert.match(edited, /EDITED TARGET/, 'in-place edit is reflected after index rebuild');
  assert.doesNotMatch(edited, />body 0</, 'old preview is gone');

  // Element replacement (the way the app applies an edit) is reflected too.
  messages[0] = { ...messages[0], content: 'REPLACED TARGET' };
  index = { channelId: CHANNEL, byId: new Map(messages.map((m) => [String(m.id), m])) };
  assert.match(MessageRenderer.createMessageHTML(reply, false, index), /REPLACED TARGET/);

  // An index built for a different channel must never be reused.
  const otherChannelIndex = { channelId: 'some-other-chan', byId: new Map(index.byId) };
  const fallback = MessageRenderer.createMessageHTML(reply, false, otherChannelIndex);
  assert.equal(fallback, MessageRenderer.createMessageHTML(reply, false),
    'a mismatched channel falls back to the original lookup');
});
