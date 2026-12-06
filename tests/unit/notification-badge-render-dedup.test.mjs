// Perf regression: NotificationManager.updateBadge() rewrote the unread badge
// strip (aria-label + textContent) on every loadNotifications() reconnect/focus
// poll and on duplicate gateway notification frames, even when the unread count
// was byte-identical. The badge is a pure function of that count; an identical
// repaint must write nothing. Counts scalar writes only, never deep-diffs
// happy-dom objects (512 MB OOM here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.formatTimestamp = () => 't';
globalThis.renderAvatar = () => {};
window.renderAvatar = globalThis.renderAvatar;
globalThis.updateTotalUnreadBadge = () => {};
window.showToast = () => {};
window.PLEXICHAT_NOTIFICATIONS_READY = true; // skip DOMContentLoaded init()

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;
manager._initialized = true;
manager.browserEnabled = false;

function freshBadge() {
  const old = document.getElementById('notification-badge');
  if (old) old.remove();
  const badge = document.createElement('span');
  badge.id = 'notification-badge';
  badge.setAttribute('role', 'img');
  badge.textContent = '0';
  badge.setAttribute('aria-label', '0 unread notifications');
  document.body.appendChild(badge);
  return badge;
}

function instrument(badge) {
  let writes = 0;
  let desc = null;
  for (let p = badge; p && !desc; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, 'textContent');
    if (d && typeof d.set === 'function') desc = d;
  }
  assert.ok(desc, 'textContent accessor found');
  Object.defineProperty(badge, 'textContent', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) { writes += 1; return desc.set.call(this, v); },
  });
  const realSetAttribute = badge.setAttribute.bind(badge);
  badge.setAttribute = (name, value) => {
    if (name === 'aria-label') writes += 1;
    return realSetAttribute(name, value);
  };
  return {
    badge,
    get writes() { return writes; },
    clearText() { desc.set.call(badge, ''); }, // external clear, uncounted
  };
}

function setup() {
  const h = instrument(freshBadge());
  manager.notifications = [];
  manager.unreadCount = 0;
  return h;
}

test('an unchanged unread count does not rewrite the badge strip', () => {
  const h = setup();
  manager.unreadCount = 3;
  manager.updateBadge();
  assert.equal(h.writes, 2, 'first paint writes aria-label and text once');
  assert.equal(h.badge.textContent, '3');
  assert.equal(h.badge.getAttribute('aria-label'), '3 unread notifications');
  assert.equal(h.badge.classList.contains('hidden'), false, 'shown on positive count');

  // Reconnect/focus polls and duplicate gateway frames re-enter with the same
  // count; none of them may touch either node.
  for (let i = 0; i < 12; i += 1) manager.updateBadge();
  assert.equal(h.writes, 2, 'identical repaints write nothing');
  assert.equal(h.badge.textContent, '3');
  assert.equal(h.badge.getAttribute('aria-label'), '3 unread notifications');
});

test('a changed count repaints exactly once, including singular/cap/zero', () => {
  const h = setup();
  manager.unreadCount = 1;
  manager.updateBadge();
  assert.equal(h.writes, 2, 'first paint');
  assert.equal(h.badge.getAttribute('aria-label'), '1 unread notification');

  manager.unreadCount = 101;
  manager.updateBadge();
  assert.equal(h.writes, 4, 'count change repaints once');
  assert.equal(h.badge.textContent, '99+', 'visible chip caps at 99+');
  assert.equal(h.badge.getAttribute('aria-label'), '101 unread notifications', 'exact count named');
  manager.updateBadge();
  assert.equal(h.writes, 4, 'unchanged again is skipped');

  manager.unreadCount = 0;
  manager.updateBadge();
  assert.equal(h.writes, 6, 'zero transition repaints once');
  assert.equal(h.badge.textContent, '0');
  assert.equal(h.badge.getAttribute('aria-label'), '0 unread notifications');
  assert.equal(h.badge.classList.contains('hidden'), true, 'hidden at zero');
});

test('the key lives on the element: a rebuilt or cleared badge repaints', () => {
  const h = setup();
  manager.unreadCount = 2;
  manager.updateBadge();
  assert.equal(h.writes, 2, 'first paint');

  h.clearText();
  manager.updateBadge();
  assert.equal(h.writes, 4, 'cleared text cannot reuse the memoized key');
  assert.equal(h.badge.textContent, '2');

  // A rebuilt badge element must paint its own copy, not reuse the old key.
  const h2 = instrument(freshBadge());
  manager.updateBadge();
  assert.equal(h2.writes, 2, 'fresh element paints once');
  assert.equal(h2.badge.textContent, '2');
  assert.equal(h2.badge.getAttribute('aria-label'), '2 unread notifications');
});
