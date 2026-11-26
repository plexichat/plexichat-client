// WCAG 3.3.1 - error identification on the login form.
//
// The login form has several controls (server address, username, password,
// access token). A client-side validation failure only wrote a form-level
// #status-message and left keyboard focus on the submit button, so a keyboard
// or screen-reader user was never told which control to correct. Failed
// validation must move focus to the first invalid control.
//
// Assertions stay scalar/boolean: no happy-dom DOM deep-diff (see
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
  await import(`../../src/js/login.js?validation-focus=${importSeq}`);
  return win.PlexiLogin;
}

function fixture(win, overrides = {}) {
  const value = (id, fallback) => overrides[id] !== undefined ? overrides[id] : fallback;
  win.document.body.innerHTML = `
    <form id="login-form">
      <div class="form-group">
        <label for="server-address">Server Address</label>
        <input id="server-address" type="text" value="${value('server-address', 'https://api.example.com')}">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="${value('username', '')}">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" type="password" value="${value('password', '')}">
      </div>
      <div class="form-group hidden" id="access-token-group">
        <input id="access-token" type="text" value="">
      </div>
      <div id="status-message" class="status-message hidden"></div>
      <button type="submit">Sign In</button>
    </form>`;
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return {}; },
  };
}

test('missing credentials move focus to the first invalid field (username)', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  const api = await loadLogin(win);
  installGlobals(win);

  const submit = win.document.querySelector('#login-form [type="submit"]');
  submit.focus();
  assert.equal(win.document.activeElement === submit, true, 'precondition: submit is focused');

  await api.handleLoginSubmit();

  assert.equal(win.document.activeElement === win.document.getElementById('username'), true,
    'focus must leave the submit button and land on the first invalid control');
  assert.match(win.document.getElementById('status-message').textContent, /username and password/i,
    'the form-level message must still explain the failure');
});

test('empty server address moves focus to the server field', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win, { 'server-address': '' });
  const api = await loadLogin(win);
  installGlobals(win);

  const submit = win.document.querySelector('#login-form [type="submit"]');
  submit.focus();

  await api.handleLoginSubmit();

  assert.equal(win.document.activeElement === win.document.getElementById('server-address'), true,
    'focus must land on the invalid server address field');
});
