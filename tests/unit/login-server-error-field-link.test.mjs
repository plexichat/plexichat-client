// WCAG 3.3.1 after the register fix (135c4b03): a login server rejection
// only wrote to the #status-message banner -- focus stayed on the
// re-enabled submit button and neither credential field was identified as
// the one to fix, unlike every client-side path in login.js (empty server
// address, malformed server address, missing credentials) and the
// register/reset/forgot server-error paths. The route's only 401 is
// "Invalid credentials", deliberately indistinguishable between a bad
// username, a bad password and locked/disabled/unverified account state
// (account-state enumeration guard), so both fields must be flagged and
// focus lands on the first -- exactly what the empty-credentials path and
// register's ambiguous 409 already do. A 400 (device-fingerprint
// validation), a 500 or anything unattributed stays banner-only rather
// than marking a field that may be correct.
// Assertions stay scalar/attribute only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
let importSeq = 0;

function installGlobals(win) {
  for (const key of ['window', 'document', 'location', 'history', 'localStorage',
    'sessionStorage', 'navigator', 'Event', 'CustomEvent', 'HTMLElement']) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? win : win[key], writable: true, configurable: true,
    });
  }
}

async function loadLogin(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/login.js?loginservererr=${importSeq}`);
  return win.PlexiLogin;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="login-form">
      <div class="form-group" id="server-address-group">
        <label for="server-address">Server</label>
        <input id="server-address" type="text" value="https://api.example.com">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="alice">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" type="password" value="CorrectHorse9!">
      </div>
      <div id="status-message" class="status-message hidden" role="status" aria-live="polite"></div>
      <button type="submit">Sign In</button>
    </form>`;
}

async function submitError(error) {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  const api = await loadLogin(win);
  installGlobals(win);
  // Stub after the module loads: importing login.js pulls in ./api, which
  // installs the real PlexiAPI and would shadow a pre-load stub (same
  // ordering as login-twofa-rejection-field-error.test.mjs).
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return { error }; },
  };
  await api.handleLoginSubmit();
  return win;
}

function describedByIds(win, id) {
  const input = win.document.getElementById(id);
  return (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
}

function assertFlagged(win, id, label) {
  const input = win.document.getElementById(id);
  const error = win.document.getElementById(`${id}-error`);
  assert.equal(input.getAttribute('aria-invalid'), 'true', `${label}: ${id} flagged invalid`);
  assert.equal(error !== null, true, `${label}: inline error exists for ${id}`);
  assert.equal(describedByIds(win, id).includes(`${id}-error`), true,
    `${label}: ${id} tied to its inline error`);
  assert.equal(error.getAttribute('role'), 'alert', `${label}: ${id} error announced`);
}

function assertClean(win, id, label) {
  const input = win.document.getElementById(id);
  assert.equal(input.getAttribute('aria-invalid'), null, `${label}: ${id} left clean`);
  assert.equal(win.document.getElementById(`${id}-error`), null, `${label}: no inline error for ${id}`);
}

test('a 401 flags both username and password, focuses username, and clears on edit', async () => {
  const win = await submitError({ code: 401, message: 'Invalid credentials' });

  assert.equal(win.document.getElementById('status-message').textContent,
    'Invalid credentials', 'server banner preserved');
  assertFlagged(win, 'username', '401');
  assertFlagged(win, 'password', '401');
  assertClean(win, 'server-address', '401');
  assert.equal(win.document.activeElement === win.document.getElementById('username'), true,
    '401: focus lands on the first flagged field');

  const username = win.document.getElementById('username');
  username.value = 'alice2';
  username.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(username.getAttribute('aria-invalid'), null, 'editing username clears its flag');
  assert.equal(win.document.getElementById('username-error'), null, 'editing username drops its inline error');
  assert.equal(win.document.getElementById('password').getAttribute('aria-invalid'), 'true',
    'editing username leaves the password flag untouched');
});

test('a 400 (device-fingerprint validation) stays banner-only and flags no field', async () => {
  const win = await submitError({ code: 400, message: 'device_fingerprint invalid' });

  assert.equal(win.document.getElementById('status-message').textContent,
    'device_fingerprint invalid', '400 announced in the banner');
  assertClean(win, 'username', '400');
  assertClean(win, 'password', '400');
  assert.equal(win.document.querySelector('#login-form [type="submit"]').disabled, false,
    '400: submit re-enabled after failure');
});

test('a 500 stays banner-only and flags no field', async () => {
  const win = await submitError({ code: 500, message: 'Internal server error during login' });

  assert.equal(win.document.getElementById('status-message').textContent,
    'Internal server error during login', '500 announced in the banner');
  assertClean(win, 'username', '500');
  assertClean(win, 'password', '500');
  assertClean(win, 'server-address', '500');
});
