// An in-tab account switch keeps this tab's modules loaded. The notification
// inbox is private per-user content (title / content_preview / sender ids), so
// the previous account's in-memory feed must not survive a switch to a second
// account. The storage keys are already namespaced per user, but the tab's
// in-memory feed is module-level state that reconcileUserScopedCache() did not
// reconcile. Regression test for that cross-user leak.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser stubs only. No happy-dom DOM deep-diff assertions (they OOM).
const storage = new Map();
globalThis.localStorage = {
  getItem(k) { return storage.has(k) ? storage.get(k) : null; },
  setItem(k, v) { storage.set(k, String(v)); },
  removeItem(k) { storage.delete(k); },
  clear() { storage.clear(); },
};
const AppState = { currentUser: null };
globalThis.window = { AppState, addEventListener() {} };

// Minimal elements for the two DOM surfaces that mirror the in-memory feed:
// the bell chip and the dropdown list. Scalar/attribute assertions only.
function makeElement() {
  const classes = new Set(['hidden']);
  const attrs = new Map();
  return {
    textContent: '',
    innerHTML: '',
    childElementCount: 0,
    scrollTop: 0,
    classList: {
      contains: (name) => classes.has(name),
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      toggle: (name) => (classes.has(name) ? (classes.delete(name), false) : (classes.add(name), true)),
    },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    querySelector() { return null; },
  };
}
const badge = makeElement();
const notificationList = makeElement();
globalThis.document = {
  addEventListener() {},
  hidden: false,
  getElementById(id) {
    if (id === 'notification-badge') return badge;
    if (id === 'notification-list') return notificationList;
    return null;
  },
};
globalThis.AppState = AppState;

const { reconcileUserScopedCache } = await import('../../src/js/app/lifecycle.js');
await import('../../src/js/notifications.js');
const NotificationManager = globalThis.window.NotificationManager;
assert.ok(NotificationManager, 'notification manager singleton must be installed');

function seedFeed(marker, unread = 1) {
  NotificationManager.notifications = [{
    id: 'srv-1',
    title: `Private mention for ${marker}`,
    content_preview: `ACCOUNT-${marker}-SECRET`,
    sender_id: `sender-${marker}`,
    channel_id: `channel-${marker}`,
    read: false,
    created_at: 1,
    server: true,
  }];
  NotificationManager.unreadCount = unread;
}

function previews() {
  return NotificationManager.notifications.map(n => n.content_preview);
}

test('a same-tab account switch drops the previous account in-memory notification feed', () => {
  storage.clear();
  AppState.currentUser = { id: 'user-A' };
  reconcileUserScopedCache('user-A'); // establish the baseline identity
  seedFeed('A', 2);

  // Paint the DOM surfaces the way the live manager would for account A.
  badge.textContent = '2';
  badge.classList.remove('hidden');
  badge.setAttribute('aria-label', '2 unread notifications');
  badge._badgeRenderKey = null;
  notificationList.innerHTML = '<div class="notification-item">ACCOUNT-A-SECRET</div>';
  notificationList.childElementCount = 1;
  notificationList._notificationRenderKey = null;

  // Identity changes but the tab's modules (and NotificationManager) stay loaded.
  AppState.currentUser = { id: 'user-B' };
  reconcileUserScopedCache('user-B');

  assert.equal(
    previews().includes('ACCOUNT-A-SECRET'), false,
    'user B must not be served user A cached notification preview',
  );
  assert.equal(NotificationManager.unreadCount, 0);
  assert.equal(badge.textContent, '0', 'the bell chip repaints to the new empty count');
  assert.equal(badge.classList.contains('hidden'), true, 'the bell chip hides when there is nothing unread');
  assert.equal(
    notificationList.innerHTML.includes('ACCOUNT-A-SECRET'), false,
    'the dropdown repaints without the previous account rows',
  );
});

test('reconciling the same account again does not discard its live feed', () => {
  storage.clear();
  // Current identity from the previous test is user-B.
  assert.equal(AppState.currentUser.id, 'user-B');
  seedFeed('B', 3);
  reconcileUserScopedCache('user-B');

  assert.deepEqual(previews(), ['ACCOUNT-B-SECRET']);
  assert.equal(NotificationManager.unreadCount, 3);
});

test('a second switch clears the second account feed as well', () => {
  storage.clear();
  AppState.currentUser = { id: 'user-C' };
  reconcileUserScopedCache('user-C');

  assert.equal(previews().includes('ACCOUNT-B-SECRET'), false);
  assert.equal(NotificationManager.unreadCount, 0);
});
