// UX: register.js flagged every client-side validation failure inline
// (aria-invalid + aria-describedby + focus) but a server rejection only
// wrote to the #error-message banner -- focus stayed on the re-enabled
// submit button and no field was identified as the one to fix (WCAG
// 3.3.1), unlike the reset-password/forgot-password server-error paths.
// The route attributes its errors: its only 409 is "Username or email
// already exists" (deliberately ambiguous, so both fields must be flagged
// and focus lands on the first), and its 400s name the field (username
// issues, "Invalid email", weak password). A 403 (registration disabled)
// or 500 cannot be attributed to a field and must stay banner-only.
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

async function loadRegister(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/register.js?regservererr=${importSeq}`);
  return win.PlexiRegister;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <div class="form-group">
        <label for="server-address">Server Address</label>
        <input id="server-address" type="text" value="https://api.example.com">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="alice">
      </div>
      <div class="form-group">
        <label for="email">Email</label>
        <input id="email" type="email" value="alice@example.com">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" type="password" value="CorrectHorse9!">
      </div>
      <div class="form-group" id="confirm-password-group">
        <label for="confirm-password">Confirm Password</label>
        <input id="confirm-password" type="password" value="CorrectHorse9!">
      </div>
      <button type="submit">Create Account</button>
    </form>
    <div id="error-message" class="hidden" role="alert"></div>`;
}

async function submitError(error) {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win);
  const api = await loadRegister(win);
  installGlobals(win);
  // Stub after the module loads: importing register.js pulls in ./api,
  // which installs the real PlexiAPI and would shadow a pre-load stub
  // (same ordering as register-submit-reentry-guard.test.mjs).
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return { error }; },
  };
  await api.handleRegisterSubmit();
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

test('a 409 flags both username and email, focuses username, and clears on edit', async () => {
  const win = await submitError({ code: 409, message: 'Username or email already exists' });

  assert.equal(win.document.getElementById('error-message').textContent,
    'Username or email already exists', 'server banner preserved');
  assertFlagged(win, 'username', '409');
  assertFlagged(win, 'email', '409');
  assertClean(win, 'password', '409');
  assert.equal(win.document.activeElement === win.document.getElementById('username'), true,
    '409: focus lands on the first flagged field');

  const username = win.document.getElementById('username');
  username.value = 'alice2';
  username.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(username.getAttribute('aria-invalid'), null, 'editing username clears its flag');
  assert.equal(win.document.getElementById('username-error'), null, 'editing username drops its inline error');
  assert.equal(win.document.getElementById('email').getAttribute('aria-invalid'), 'true',
    'editing username leaves the email flag untouched');
});

test('a 400 naming the username flags only the username field', async () => {
  const win = await submitError({
    code: 400,
    message: "Invalid: ['Username must be at least 3 characters']",
  });

  assertFlagged(win, 'username', '400 username');
  assertClean(win, 'email', '400 username');
  assertClean(win, 'password', '400 username');
  assert.equal(win.document.activeElement === win.document.getElementById('username'), true,
    '400 username: focus moved to the username field');
});

test('a 400 "Invalid email" flags only the email field', async () => {
  const win = await submitError({ code: 400, message: 'Invalid email' });

  assertFlagged(win, 'email', '400 email');
  assertClean(win, 'username', '400 email');
  assertClean(win, 'password', '400 email');
  assert.equal(win.document.activeElement === win.document.getElementById('email'), true,
    '400 email: focus moved to the email field');
});

test('a weak-password 400 flags only the password field', async () => {
  const win = await submitError({
    code: 400,
    message: "Weak: ['Password must be at least 12 characters']",
  });

  assertFlagged(win, 'password', '400 weak password');
  assertClean(win, 'username', '400 weak password');
  assertClean(win, 'email', '400 weak password');
  assert.equal(win.document.activeElement === win.document.getElementById('password'), true,
    '400 weak password: focus moved to the password field');
});

test('a 403 (registration disabled) stays banner-only and flags no field', async () => {
  const win = await submitError({ code: 403, message: 'Registration is disabled' });

  assert.equal(win.document.getElementById('error-message').textContent,
    'Registration is disabled', '403 announced in the banner');
  assertClean(win, 'username', '403');
  assertClean(win, 'email', '403');
  assertClean(win, 'password', '403');
  assert.equal(win.document.querySelector('#register-form [type="submit"]').disabled, false,
    '403: submit re-enabled after failure');
});

test('a 500 stays banner-only and flags no field', async () => {
  const win = await submitError({ code: 500, message: 'Internal server error during registration' });

  assert.equal(win.document.getElementById('error-message').textContent,
    'Internal server error during registration', '500 announced in the banner');
  assertClean(win, 'username', '500');
  assertClean(win, 'email', '500');
  assertClean(win, 'password', '500');
});
