// UX regression: the settings "Log Out" trigger had no pending state and no
// re-entry fence. Teardown (crypto clear, IndexedDB deletes, network logout)
// plus the redirect delay can take seconds, so a second activation re-ran the
// whole destructive sequence and stacked a second redirect while the link
// still looked idle. Pin the busy/disabled state and the single teardown.
// Scalar assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings' });
for (const key of ['window', 'document', 'location', 'history', 'localStorage',
  'sessionStorage', 'navigator', 'Event', 'CustomEvent', 'HTMLElement']) {
  Object.defineProperty(globalThis, key, {
    value: key === 'window' ? win : win[key], writable: true, configurable: true,
  });
}

document.body.innerHTML = '<a href="#" class="danger" id="logout-btn">Log Out</a>';

let confirms = 0;
globalThis.confirm = () => {
  confirms += 1;
  return true;
};

const pendingClears = [];
let clearCalls = 0;
globalThis.clearCache = () => {
  clearCalls += 1;
  return new Promise((resolve) => { pendingClears.push(resolve); });
};

const authFailures = [];
globalThis.handleAuthFailure = (reason) => { authFailures.push(reason); };

const { PlexiAPI } = await import('../../src/js/api.js');
let logoutCalls = 0;
PlexiAPI.logout = async () => { logoutCalls += 1; };

const { setupLogout } = await import('../../src/js/settings/logout.js?pending-state');
setupLogout();

const btn = document.getElementById('logout-btn');

test('logout exposes a pending state and ignores re-entry while teardown runs', async () => {
  btn.click();
  btn.click();
  await new Promise((resolve) => { setTimeout(resolve, 20); });

  assert.equal(confirms, 1, 'a second activation must not re-prompt');
  assert.equal(clearCalls, 1, 'cache teardown must run once');
  assert.equal(btn.getAttribute('aria-busy'), 'true', 'pending state is exposed');
  assert.equal(btn.getAttribute('aria-disabled'), 'true', 'trigger is announced as unavailable');
  assert.match(btn.textContent, /Logging out/, 'visible pending label');

  for (const release of pendingClears) release();
  await new Promise((resolve) => { setTimeout(resolve, 600); });

  assert.equal(logoutCalls, 1, 'API logout must run once');
  assert.equal(authFailures.length, 1, 'exactly one redirect hand-off');
  assert.equal(authFailures[0], 'User logged out');
});
