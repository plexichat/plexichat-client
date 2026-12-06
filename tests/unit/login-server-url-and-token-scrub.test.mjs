// Regression cover for two auth-page weaknesses:
//
//  1. login.js used to seed the API base from the *raw* injected
//     PLEXICHAT_CONFIG.serverUrl / stored value and from the user field with
//     only a `startsWith("http")` check. `//attacker.example` normalized to
//     `https:////attacker.example`, so the login POST — with the username and
//     password in its JSON body — was sent to the attacker origin. The API
//     fetch gate strips ambient cookies cross-origin but cannot protect a
//     secret in the body, so the address must be validated at the source.
//
//  2. reset-password-page.js only scrubbed a token from the URL when the token
//     input existed, leaving a live token in the address bar / history on a
//     partial DOM and never scrubbing a query-only ?token= leak.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';

function installGlobals(win) {
  const keys = [
    'window', 'document', 'location', 'history', 'localStorage',
    'sessionStorage', 'navigator', 'Event', 'CustomEvent', 'HTMLElement',
  ];
  for (const key of keys) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? win : win[key],
      writable: true,
      configurable: true,
    });
  }
}

let importSeq = 0;
async function loadLogin(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/login.js?login-url=${importSeq}`);
  const api = win.PlexiLogin;
  assert.equal(typeof api?.isValidServerAddress, 'function');
  assert.equal(typeof api?.normalizeServerAddress, 'function');
  return api;
}

// --- validator unit cases ----------------------------------------------------

test('login server validator accepts legitimate web addresses', async () => {
  const win = new Window({ url: `${ORIGIN}/login.html` });
  const { normalizeServerAddress } = await loadLogin(win);
  const allowed = [
    ['https://api.example.com', 'https://api.example.com'],
    ['http://localhost:8080', 'http://localhost:8080'],
    ['https://api.example.com/', 'https://api.example.com'],
    ['api.example.com', 'https://api.example.com'],
    ['https://api.example.com/api/v1', 'https://api.example.com/api/v1'],
  ];
  for (const [input, expected] of allowed) {
    assert.equal(normalizeServerAddress(input), expected, `expected allowed: ${input}`);
  }
});

test('login server validator rejects authority / credential / scheme attacks', async () => {
  const win = new Window({ url: `${ORIGIN}/login.html` });
  const { isValidServerAddress, normalizeServerAddress } = await loadLogin(win);
  for (const attack of [
    '//attacker.example',              // protocol-relative authority
    '\\\\attacker.example',            // backslash authority
    'https:\\attacker.example',        // backslash disguised authority
    'https://user:pass@attacker.example',
    'javascript:alert(1)',
    'data:text/html,<script>',
    'https://api.example.com\nX: 1',   // control-char smuggle
    'https://api.example.com\u0000',
    'x'.repeat(2049),                  // oversized
    null,
    undefined,
    42,
  ]) {
    assert.equal(isValidServerAddress(attack), false, `expected invalid: ${String(attack)}`);
    assert.equal(normalizeServerAddress(attack), null, `expected null: ${String(attack)}`);
  }
  // Resolves as a same-origin relative path so it passes the source check, but
  // the normalized absolute form is opaque and must still be rejected.
  assert.equal(normalizeServerAddress('https:attacker.example'), null);
});

// --- end-to-end: the password must not be posted to an attacker origin -------

test('login submit refuses an injected protocol-relative server URL', async () => {
  const win = new Window({ url: `${ORIGIN}/login.html` });
  win.document.body.innerHTML = `
    <form id="login-form">
      <input id="server-address" value="//attacker.example">
      <input id="username" value="alice">
      <input id="password" value="CorrectHorse9!">
      <input id="access-token" value="">
      <button type="submit">Sign In</button>
    </form>
    <div id="status-message" class="hidden"></div>`;

  const api = await loadLogin(win);
  const requests = [];
  win.PlexiAPI = {
    token: null,
    init(base) { this.base = base; },
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request(method, endpoint, body) {
      requests.push({ method, endpoint, body });
      return {};
    },
  };

  await api.handleLoginSubmit();

  assert.equal(requests.length, 0, 'no login POST must be sent to the attacker origin');
  assert.equal(win.localStorage.getItem('plexichat_server_url'), null, 'storage must not be poisoned');
  assert.match(win.document.getElementById('status-message').textContent, /valid server address/i);
});

test('login submit still posts credentials to a legitimate configured server', async () => {
  const win = new Window({ url: `${ORIGIN}/login.html` });
  win.document.body.innerHTML = `
    <form id="login-form">
      <input id="server-address" value="https://api.example.com">
      <input id="username" value="alice">
      <input id="password" value="CorrectHorse9!">
      <input id="access-token" value="">
      <button type="submit">Sign In</button>
    </form>
    <div id="status-message" class="hidden"></div>`;

  const api = await loadLogin(win);
  const requests = [];
  win.PlexiAPI = {
    token: null,
    init(base) { this.base = base; },
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request(method, endpoint, body) {
      requests.push({ method, endpoint, body });
      return {};
    },
  };

  await api.handleLoginSubmit();

  assert.equal(requests.length, 1, 'legitimate login must still proceed');
  assert.equal(requests[0].endpoint, '/auth/login');
  assert.deepEqual(requests[0].body, { username: 'alice', password: 'CorrectHorse9!' });
  assert.equal(win.PlexiAPI.base, 'https://api.example.com');
  assert.equal(win.localStorage.getItem('plexichat_server_url'), 'https://api.example.com');
});

// --- reset token must never linger in the URL --------------------------------

const resetSource = readFileSync(
  new URL('../../public/js/reset-password-page.js', import.meta.url),
  'utf8',
);

function evalReset(url) {
  const win = new Window({ url });
  // Deliberately no form / token input: the scrub must not depend on the DOM.
  win.eval(resetSource);
  return win;
}

test('reset page scrubs a fragment token even without the token input', () => {
  const win = evalReset(`${ORIGIN}/reset-password.html#token=frag-xyz`);
  assert.ok(!win.location.href.includes('frag-xyz'), `token must be scrubbed: ${win.location.href}`);
});

test('reset page scrubs a query-only token from the URL', () => {
  const win = evalReset(`${ORIGIN}/reset-password.html?token=query-leak`);
  assert.ok(!win.location.href.includes('query-leak'), `token must be scrubbed: ${win.location.href}`);
});
