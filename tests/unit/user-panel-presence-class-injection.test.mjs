// Regression: the current user's presence status is echoed from web storage
// ("plexichat-connected-status") and from setUserStatus callers into a
// `className` template in user-panel.js. A crafted value such as
// "online hidden admin-badge" injected arbitrary CSS classes into the user
// panel, allowing stored UI redressing / hiding of security-relevant UI — the
// same sink already hardened for server presence in members.js via
// normalizePresenceStatus. The value that reaches the class attribute is now
// restricted to the tokens the client actually styles.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentUser: { id: 'user-1', username: 'victim' } };
window.showToast = () => {};
window.renderAvatar = () => {};
globalThis.PlexiAPI = {
  async updatePresence() {
    return {};
  },
};

const { updateUserPanel, setUserStatus } = await import('../../src/js/app/user-panel.js');

function mountPanel() {
  document.body.innerHTML = `
    <div id="user-avatar"></div>
    <div id="username-display"></div>
    <div id="status-display"></div>
    <div id="user-presence-dot" class="presence-dot offline"></div>
    <div id="user-panel"></div>
  `;
  return document.getElementById('user-presence-dot');
}

function reset() {
  localStorage.clear();
  globalThis.AppState = { currentUser: { id: 'user-1', username: 'victim' } };
}

test('a poisoned stored status cannot inject CSS classes via updateUserPanel', async () => {
  reset();
  const dot = mountPanel();
  localStorage.setItem('plexichat-connected-status', 'online hidden injected-class');

  await updateUserPanel();

  assert.equal(dot.className, 'presence-dot offline',
    'unknown/trailing class tokens must degrade to the offline fallback');
  assert.equal(dot.classList.contains('hidden'), false, 'no injected hidden class');
  assert.equal(dot.classList.contains('injected-class'), false, 'no injected arbitrary class');
});

test('legitimate stored statuses still render their own presence class', async () => {
  for (const status of ['online', 'idle', 'dnd', 'invisible']) {
    reset();
    const dot = mountPanel();
    localStorage.setItem('plexichat-connected-status', status);

    await updateUserPanel();

    // "invisible" is scrubbed to "offline" for display, matching production.
    const expected = status === 'invisible' ? 'offline' : status;
    assert.equal(dot.className, `presence-dot ${expected}`);
  }
});

test('setUserStatus never injects classes from a hostile status argument', async () => {
  reset();
  const dot = mountPanel();

  await setUserStatus('dnd" onmouseover="alert(1) hidden');

  assert.equal(dot.className, 'presence-dot offline',
    'a hostile status argument is degraded before it reaches className');
  assert.equal(dot.getAttribute('onmouseover'), null, 'no attribute breakout');
  assert.equal(dot.classList.contains('hidden'), false, 'no injected hidden class');
});

test('a legitimate setUserStatus still applies the matching class', async () => {
  reset();
  const dot = mountPanel();

  await setUserStatus('idle');

  assert.equal(dot.className, 'presence-dot idle');
});
