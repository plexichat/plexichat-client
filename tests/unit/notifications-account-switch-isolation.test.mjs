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
globalThis.document = { addEventListener() {}, hidden: false };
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
  seedFeed('A');

  // Identity changes but the tab's modules (and NotificationManager) stay loaded.
  AppState.currentUser = { id: 'user-B' };
  reconcileUserScopedCache('user-B');

  assert.equal(
    previews().includes('ACCOUNT-A-SECRET'), false,
    'user B must not be served user A cached notification preview',
  );
  assert.equal(NotificationManager.unreadCount, 0);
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
