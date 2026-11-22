// Regression: the friends list builders and the personal-note renderer used the
// mutable `window.escapeHtml` / `window.escapeAttribute` bridges installed by
// ui/index.js to escape server-controlled fields before interpolating them into
// `innerHTML`. Those bridges are plain writable globals: a DOM-clobbered name,
// a third-party script, or a load order where the UI barrel has not run can
// replace them with identity functions, which turns an incoming friend request
// `message`, a friend's `username`/`custom_status`, or a note body into stored
// XSS. All of these renderers now use the canonical static imports from
// ui/sanitize.js. This test deliberately clobbers the bridges before importing
// them, so any renderer that still reads them injects raw markup and fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';
const ATTR_PAYLOAD = 'a" onmouseover="window.__pwned=1';

// The tampered bridges: identity functions. A non-vacuous check below confirms
// they are really installed before the modules under test are imported.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
window.sanitizeUrl = identity;

globalThis.getAvatarColor = () => '#5865f2';
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.formatTimestamp = () => '12:00';
globalThis.AppState = {
  currentUser: { id: 'me', username: PAYLOAD },
  relationships: [],
  currentServer: null,
  currentChannel: null,
};
window.AppState = globalThis.AppState;

const { createFriendItem } = await import('../../src/js/friends/lists/friends.js');
const { createFriendRequestItem } = await import('../../src/js/friends/lists/requests.js');
const { createBlockedItem } = await import('../../src/js/friends/lists/blocked.js');
const { createNoteHTML } = await import('../../src/js/friends/notes/render.js');

function assertNoInjection(el) {
  assert.equal(window.__pwned, undefined, 'no inline handler executed');
  assert.equal(el.querySelector('img'), null, 'no img injected');
  assert.equal(el.querySelector('svg'), null, 'no svg injected');
  assert.equal(el.getAttribute('onmouseover'), null, 'no attribute breakout on the row itself');
}

test('the escape bridges are genuinely clobbered (non-vacuous)', () => {
  assert.equal(window.escapeHtml(PAYLOAD), PAYLOAD);
  assert.equal(window.escapeAttribute(ATTR_PAYLOAD), ATTR_PAYLOAD);
});

test('incoming friend request message and username cannot inject markup', () => {
  const el = createFriendRequestItem({
    user_id: 'u1',
    username: PAYLOAD,
    message: PAYLOAD,
  });
  assertNoInjection(el);
  assert.match(el.querySelector('.friend-request-message').textContent, /<img/);
});

test('friend row name and custom status cannot inject markup', () => {
  const el = createFriendItem({
    user_id: 'u2',
    username: PAYLOAD,
    presence: { status: 'online', custom_status: PAYLOAD },
  });
  assertNoInjection(el);
});

test('blocked user name cannot inject markup', () => {
  const el = createBlockedItem({ user_id: 'u3', username: PAYLOAD });
  assertNoInjection(el);
});

test('personal note body and id are escaped with clobbered bridges', () => {
  const html = createNoteHTML({
    id: ATTR_PAYLOAD,
    content: PAYLOAD,
    created_at: 1718452800000,
  });
  assert.doesNotMatch(html, /<img/, 'note body markup is escaped');
  assert.doesNotMatch(html, /onmouseover="/, 'note id cannot break out of data-message-id');
  assert.match(html, /&quot;/, 'quotes are entity-encoded');
  assert.equal(window.__pwned, undefined);
});
