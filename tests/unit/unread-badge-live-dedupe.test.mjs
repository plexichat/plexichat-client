// A11Y regression (WCAG 4.1.3): updateUnreadUI() repaints EVERY unread badge
// on every unread/gateway event, not only the channel whose count changed. The
// badge is a retained polite status region, and assigning identical text still
// replaces its text node, so an unchanged count was re-announced whenever any
// other channel received a message. The paint must be a no-op unless the
// visible count (or its accessible name) actually changes. Scalar/attribute
// assertions only -- comparing happy-dom nodes would make a failing assertion
// deep-diff a huge circular DOM object.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.AppState = {
  unreadCounts: {},
  channels: {},
  servers: [],
  currentServer: null,
  currentUser: null,
  lastRead: {},
};

const { updateUnreadUI } = await import(
  '../../src/js/modules/servers/parts/server-unread-create.js'
);

function addChannel(id) {
  const item = document.createElement('div');
  item.className = 'channel-item';
  item.setAttribute('data-channel-id', id);
  document.body.appendChild(item);
  return item;
}

function mountUnread(id, count) {
  document.body.innerHTML = '';
  AppState.unreadCounts = { [id]: count };
  const item = addChannel(id);
  updateUnreadUI();
  return item.querySelector('.unread-count-badge');
}

test('an unchanged unread count keeps the live text node', () => {
  const badge = mountUnread('c1', 2);
  assert.equal(badge.textContent, '2');
  const painted = badge.firstChild;

  // A message in another channel repaints the whole unread UI.
  AppState.unreadCounts = { c1: 2, c2: 1 };
  updateUnreadUI();

  assert.equal(badge.textContent, '2');
  assert.equal(badge.firstChild === painted, true,
    'identical count must not replace the live region text node');
  assert.equal(badge.getAttribute('aria-label'), '2 unread messages');
});

test('a real unread count change repaints the badge', () => {
  const badge = mountUnread('c3', 2);
  const painted = badge.firstChild;

  AppState.unreadCounts = { c3: 7 };
  updateUnreadUI();

  assert.equal(badge.textContent, '7');
  assert.equal(badge.firstChild === painted, false,
    'a distinct count is announced');
  assert.equal(badge.getAttribute('aria-label'), '7 unread messages');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
});

test('the 99+ cap does not re-announce past the cap', () => {
  const badge = mountUnread('c4', 100);
  assert.equal(badge.textContent, '99+');
  const painted = badge.firstChild;

  AppState.unreadCounts = { c4: 101 };
  updateUnreadUI();

  assert.equal(badge.textContent, '99+');
  assert.equal(badge.firstChild === painted, true,
    'the capped glyphs are unchanged, so the region stays silent');
  assert.equal(badge.getAttribute('aria-label'), '101 unread messages',
    'the exact count still reaches the accessible name');
});
