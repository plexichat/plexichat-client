// Usability regression: login validation failures used to live only in the
// single form-level #status-message. The offending control was never flagged
// for assistive tech, had no inline message tied to it, and a screen-reader
// user who landed on the first invalid control could not tell what was wrong.
// Each client-side failure must now be visible, say what to fix, be linked to
// its control (aria-invalid + aria-describedby) and take focus.
//
// Assertions stay scalar/boolean on purpose: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is dangerous here).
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
  await import(`../../src/js/login.js?field-error=${importSeq}`);
  return win.PlexiLogin;
}

function fixture(win, overrides = {}) {
  const value = (id, fallback) => overrides[id] !== undefined ? overrides[id] : fallback;
  win.document.body.innerHTML = `
    <form id="login-form">
      <div class="form-group" id="server-address-group">
        <label for="server-address">Server</label>
        <input id="server-address" type="text" value="${value('server-address', 'https://api.example.com')}">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="${value('username', 'alice')}">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" type="password" value="${value('password', 'CorrectHorse9!')}">
      </div>
      <div id="status-message" class="status-message hidden" role="status" aria-live="polite"></div>
      <button type="submit">Sign In</button>
    </form>
    <form id="twofa-form">
      <div class="form-group">
        <label for="twofa-code">Code</label>
        <input id="twofa-code" type="text" value="${value('twofa-code', '')}">
      </div>
      <div id="twofa-error" class="error-message"></div>
      <button type="submit">Verify</button>
    </form>`;
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return {}; },
  };
}

/** Assert a field carries a visible, announced, linked, focused inline error. */
function assertLinkedError(win, inputId, pattern, label) {
  const input = win.document.getElementById(inputId);
  const error = win.document.getElementById(`${inputId}-error`);
  assert.ok(error, `${label}: an inline error element must exist`);
  assert.equal(error.getAttribute('role'), 'alert', `${label}: the error must be announced`);
  assert.match(error.textContent, pattern, `${label}: the error must say what to fix`);
  assert.equal(error.classList.contains('field-error'), true, `${label}: the error must be styled visibly`);
  assert.equal(input.getAttribute('aria-invalid') === 'true', true,
    `${label}: the control must be flagged invalid`);

  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes(error.id), true,
    `${label}: aria-describedby must reference the inline error`);
  const resolved = ids.map((id) => win.document.getElementById(id)).filter(Boolean);
  assert.equal(resolved.includes(error), true,
    `${label}: every referenced id must resolve to a real message`);
  assert.equal(win.document.activeElement === input, true,
    `${label}: focus must move to the invalid control`);
}

test('an empty server address gets a visible, field-linked, focused error', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win, { 'server-address': '' });
  const api = await loadLogin(win);
  installGlobals(win);

  await api.handleLoginSubmit();

  assertLinkedError(win, 'server-address', /server address/i, 'server address');
  assert.match(win.document.getElementById('status-message').textContent, /server address/i,
    'the form-level banner must keep explaining the failure too');
});

test('a malformed server address gets an actionable inline error, not a generic one', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win, { 'server-address': 'not a url' });
  const api = await loadLogin(win);
  installGlobals(win);

  await api.handleLoginSubmit();

  const error = win.document.getElementById('server-address-error');
  assert.ok(error, 'an inline error must be shown for a malformed address');
  assert.match(error.textContent, /http/i, 'the message must say what a valid address looks like');
  assertLinkedError(win, 'server-address', /address/i, 'malformed server address');
});

test('missing credentials flag both fields and focus the first invalid one', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win, { username: '', password: '' });
  const api = await loadLogin(win);
  installGlobals(win);

  await api.handleLoginSubmit();

  const username = win.document.getElementById('username');
  const password = win.document.getElementById('password');
  for (const [input, pattern] of [[username, /username/i], [password, /password/i]]) {
    const error = win.document.getElementById(`${input.id}-error`);
    assert.ok(error, `${input.id} must carry its own inline message`);
    assert.match(error.textContent, pattern, `${input.id} message must name the field`);
    assert.equal(input.getAttribute('aria-invalid') === 'true', true,
      `${input.id} must be flagged invalid`);
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    assert.equal(ids.includes(error.id), true, `${input.id} must reference its error`);
  }
  assert.equal(win.document.activeElement === username, true,
    'focus must land on the first invalid control');
});

test('a missing 2FA code is linked to the code field and announced', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win, { 'twofa-code': '' });
  const api = await loadLogin(win);
  installGlobals(win);

  await api.handleTwoFaSubmit();

  assertLinkedError(win, 'twofa-code', /code/i, '2FA code');
});

test('correcting an invalid field clears its inline error and invalid state', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win, { 'server-address': '' });
  const api = await loadLogin(win);
  installGlobals(win);

  await api.handleLoginSubmit();
  assertLinkedError(win, 'server-address', /server address/i, 'server address');

  const input = win.document.getElementById('server-address');
  input.value = 'https://api.example.com';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));

  assert.equal(win.document.getElementById('server-address-error'), null,
    'the inline error must disappear as soon as the user corrects the field');
  assert.equal(input.hasAttribute('aria-invalid'), false,
    'aria-invalid must be removed on correction');
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('server-address-error'), false,
    'a stale aria-describedby reference must not be left behind');
});
