// Regression: gateway READY (user.presence.status) and PRESENCE_UPDATE
// (status) payloads are server-controlled and were interpolated raw into the
// user panel's `className`. A crafted value such as "online hidden admin-badge"
// injected arbitrary CSS classes (UI redressing / hiding security-relevant
// UI) — the same sink already hardened for member presence in members.js.
// The status is now whitelisted before it reaches the class attribute.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentUser: { id: 'user-1' }, channels: {} };
window.AppState = globalThis.AppState;
globalThis.updateUserPanel = () => {};
globalThis.handlePresenceUpdate = () => {};
window.showToast = () => {};

const { handleGatewayDispatch } = await import('../../src/js/websocket-dispatch.js');

function mountPanel() {
  document.body.innerHTML = `
    <div id="user-presence-dot" class="presence-dot offline"></div>
    <div id="status-display"></div>
  `;
  return document.getElementById('user-presence-dot');
}

function reset() {
  localStorage.clear();
  globalThis.AppState = { currentUser: { id: 'user-1' }, channels: {} };
  window.AppState = globalThis.AppState;
}

test('a hostile PRESENCE_UPDATE status cannot inject CSS classes', () => {
  reset();
  const dot = mountPanel();

  handleGatewayDispatch({}, 'PRESENCE_UPDATE', {
    user_id: 'user-1',
    status: 'online hidden injected-class',
  });

  assert.equal(dot.className, 'presence-dot offline',
    'unknown/trailing class tokens degrade to the offline fallback');
  assert.equal(dot.classList.contains('hidden'), false);
  assert.equal(dot.classList.contains('injected-class'), false);
});

test('a hostile READY presence status cannot inject CSS classes', () => {
  reset();
  const dot = mountPanel();

  handleGatewayDispatch({}, 'READY', {
    session_id: 'session-1',
    user: { id: 'user-1', presence: { status: 'dnd hidden injected-class' } },
  });

  assert.equal(dot.className, 'presence-dot offline');
  assert.equal(dot.classList.contains('hidden'), false);
  assert.equal(dot.classList.contains('injected-class'), false);
});

test('legitimate gateway statuses still render their own presence class', () => {
  for (const status of ['online', 'idle', 'dnd', 'invisible', 'offline']) {
    reset();
    const dot = mountPanel();

    handleGatewayDispatch({}, 'PRESENCE_UPDATE', {
      user_id: 'user-1',
      status,
    });

    assert.equal(dot.className, `presence-dot ${status}`);
  }
});

test('READY falls back to a poisoned local status without injecting classes', () => {
  reset();
  const dot = mountPanel();
  localStorage.setItem('plexichat-connected-status', 'online hidden injected-class');

  handleGatewayDispatch({}, 'READY', { session_id: 'session-1' });

  assert.equal(dot.className, 'presence-dot offline');
  assert.equal(dot.classList.contains('hidden'), false);
});
