// Regression cover for the registration entry pages' server-address gate.
//
// src/js/register.js used to seed the API base from the raw injected
// PLEXICHAT_CONFIG.serverUrl, raw stored values and the field value with only a
// `startsWith("http")` check. `//attacker.example` normalizes to
// `https:////attacker.example`, so the registration POST — whose JSON body
// carries the new account's email and password — was sent to the attacker
// origin. The API fetch gate strips ambient cookies cross-origin but cannot
// protect a secret in the body, so the address must be validated at the source.
// The shipped classic prefill script (public/js/register-page.js) likewise used
// to persist the raw config serverUrl, poisoning storage for the other entry
// pages (including the OAuth callback).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
const SHIPPED_PREFILL = readFileSync(
  new URL('../../public/js/register-page.js', import.meta.url),
  'utf8',
);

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
async function loadRegister(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/register.js?reg=${importSeq}`);
  const api = win.PlexiRegister;
  assert.equal(typeof api?.isValidServerAddress, 'function');
  assert.equal(typeof api?.normalizeServerAddress, 'function');
  return api;
}

function registerFixture(win, serverValue) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <input id="server-address" value="${serverValue || ''}">
      <input id="username" value="alice">
      <input id="email" value="alice@example.com">
      <input id="password" type="password" value="CorrectHorse9!">
      <input id="confirm-password" type="password" value="CorrectHorse9!">
      <input id="access-token" value="">
      <button type="submit">Create Account</button>
    </form>
    <div id="error-message" class="hidden"></div>
    <div id="server-status-dot"></div>`;
}

function stubApi(win) {
  const calls = { init: [], requests: [] };
  win.PlexiAPI = {
    token: null,
    init(base) { calls.init.push(base); this.base = base; },
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request(method, endpoint, body) {
      calls.requests.push({ method, endpoint, body });
      return {};
    },
  };
  return calls;
}

function errorText(win) {
  return win.document.getElementById('error-message').textContent;
}

// --- validator unit cases ----------------------------------------------------

test('register server validator accepts legitimate web addresses', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  const { normalizeServerAddress } = await loadRegister(win);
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

test('register server validator rejects authority / credential / scheme attacks', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  const { isValidServerAddress, normalizeServerAddress } = await loadRegister(win);
  for (const attack of [
    '//attacker.example',
    '\\\\attacker.example',
    'https:\\attacker.example',
    'https://user:pass@attacker.example',
    'javascript:alert(1)',
    'data:text/html,<script>',
    'https://api.example.com\nX: 1',
    'https://api.example.com\u0000',
    'x'.repeat(2049),
    null,
    undefined,
    42,
  ]) {
    assert.equal(isValidServerAddress(attack), false, `expected invalid: ${String(attack)}`);
    assert.equal(normalizeServerAddress(attack), null, `expected null: ${String(attack)}`);
  }
  assert.equal(normalizeServerAddress('https:attacker.example'), null);
});

// --- end-to-end: the registration body must not reach an attacker origin -----

test('register submit refuses a protocol-relative server address', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  registerFixture(win, '//attacker.example');
  const calls = stubApi(win);
  const api = await loadRegister(win);

  await api.handleRegisterSubmit();

  assert.equal(calls.requests.length, 0, 'no registration POST must be sent');
  assert.equal(calls.init.length, 0, 'the API client must not be pointed at the attacker');
  assert.equal(win.localStorage.getItem('plexichat_server_url'), null, 'storage must not be poisoned');
  assert.match(errorText(win), /valid server address/i);
});

test('register submit refuses backslash and credentialed server addresses', async () => {
  for (const attack of [
    'https:\\attacker.example',
    'https://user:pass@attacker.example',
    'https://api.example.com\nX: 1',
  ]) {
    const win = new Window({ url: `${ORIGIN}/register.html` });
    registerFixture(win, attack);
    const calls = stubApi(win);
    const api = await loadRegister(win);

    await api.handleRegisterSubmit();

    assert.equal(calls.requests.length, 0, `${attack}: no POST must be sent`);
    assert.equal(calls.init.length, 0, `${attack}: API client must not be initialized`);
    assert.equal(win.localStorage.getItem('plexichat_server_url'), null);
  }
});

test('register submit still posts the credentials to a legitimate server', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  registerFixture(win, 'https://api.example.com');
  const calls = stubApi(win);
  const api = await loadRegister(win);

  await api.handleRegisterSubmit();

  assert.equal(calls.requests.length, 1, 'legitimate registration must still proceed');
  assert.equal(calls.requests[0].method, 'POST');
  assert.equal(calls.requests[0].endpoint, '/auth/register');
  assert.deepEqual(calls.requests[0].body, {
    username: 'alice',
    email: 'alice@example.com',
    password: 'CorrectHorse9!',
  });
  assert.deepEqual(calls.init, ['https://api.example.com']);
  assert.equal(win.localStorage.getItem('plexichat_server_url'), 'https://api.example.com');
});

// --- tampered config / poisoned storage must not seed the API base -----------

test('register init ignores a tampered config URL and prefers a valid stored one', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  win.localStorage.setItem('plexichat_server_url', 'https://stored.example.com');
  win.PLEXICHAT_CONFIG = { serverUrl: '//attacker.example' };
  registerFixture(win, '');
  const calls = stubApi(win);
  const api = await loadRegister(win);

  await api.initRegisterPage();

  assert.equal(
    win.document.getElementById('server-address').value,
    'https://stored.example.com',
    'the attacker URL must not be displayed',
  );
  assert.equal(
    win.localStorage.getItem('plexichat_server_url'),
    'https://stored.example.com',
    'the attacker URL must not be persisted',
  );
  for (const base of calls.init) {
    assert.doesNotMatch(base, /attacker\.example/, 'API base must never be the attacker');
  }
});

test('register init fails closed when both config and storage are poisoned', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  win.localStorage.setItem('plexichat_server_url', '\\\\attacker.example');
  win.PLEXICHAT_CONFIG = { serverUrl: 'https://user:pass@attacker.example' };
  registerFixture(win, '');
  const calls = stubApi(win);
  const api = await loadRegister(win);

  await api.initRegisterPage();

  assert.equal(win.document.getElementById('server-address').value, '');
  assert.equal(win.localStorage.getItem('plexichat_server_url'), '\\\\attacker.example');
  assert.equal(calls.init.length, 0, 'no probe must be sent to a poisoned address');
});

// --- shipped classic prefill script -----------------------------------------

function prefillFixture(win) {
  win.document.body.innerHTML = `
    <input id="server-address">
    <div id="server-address-group"></div>`;
}

test('shipped register prefill refuses a tampered config server URL', () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  win.PLEXICHAT_CONFIG = { serverUrl: '//attacker.example' };
  win.localStorage.setItem('plexichat_server_url', 'https://stored.example.com');
  prefillFixture(win);

  win.eval(SHIPPED_PREFILL);

  assert.equal(win.document.getElementById('server-address').value, 'https://stored.example.com');
  assert.equal(
    win.localStorage.getItem('plexichat_server_url'),
    'https://stored.example.com',
    'a tampered config must not be written back to storage',
  );
});

test('shipped register prefill refuses poisoned stored addresses', () => {
  for (const poisoned of [
    '//attacker.example',
    'https://user:pass@attacker.example',
    'https://api.example.com\nX: 1',
  ]) {
    const win = new Window({ url: `${ORIGIN}/register.html` });
    win.localStorage.setItem('plexichat_server_url', poisoned);
    prefillFixture(win);

    win.eval(SHIPPED_PREFILL);

    assert.equal(win.document.getElementById('server-address').value, '', `${poisoned}: must not be prefilled`);
    assert.equal(win.localStorage.getItem('plexichat_server_url'), poisoned);
  }
});

test('shipped register prefill still uses a legitimate config server URL', () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  win.PLEXICHAT_CONFIG = { serverUrl: 'https://api.example.com' };
  prefillFixture(win);

  win.eval(SHIPPED_PREFILL);

  assert.equal(win.document.getElementById('server-address').value, 'https://api.example.com');
  assert.equal(win.localStorage.getItem('plexichat_server_url'), 'https://api.example.com');
});
