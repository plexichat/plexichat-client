// Regressions for OAuth redirect handling and credential-slot separation in
// the client auth entry points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
const FALLBACK = `${ORIGIN}/oauth-callback.html`;

async function runCallback({ redirectUri, storedRedirect, serverMessage } = {}) {
  const params = new URLSearchParams({ code: 'c', state: 's', provider: 'google' });
  if (redirectUri !== undefined) params.set('redirect_uri', redirectUri);
  const window = new Window({ url: `${ORIGIN}/oauth-callback.html?${params}` });
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.location = window.location;
  globalThis.localStorage = window.localStorage;
  globalThis.sessionStorage = window.sessionStorage;
  globalThis.Notification = class {};
  if (storedRedirect !== undefined) {
    window.localStorage.setItem('plexichat_oauth_redirect_uri', storedRedirect);
  }
  const statusEl = window.document.createElement('div');
  statusEl.id = 'oauth-status';
  window.document.body.appendChild(statusEl);

  const tokenSetCalls = [];
  const api = {
    init() {},
    _setAccessToken(value) { tokenSetCalls.push(value); },
    _bearer: null,
    set token(value) { this._bearer = value; },
    get token() { return this._bearer; },
  };
  let body = null;
  globalThis.fetch = async (_url, options) => {
    try { body = JSON.parse(options.body); } catch { /* not JSON */ }
    return { json: async () => serverMessage || { token: 'test-token' } };
  };

  const cacheBust = `?case=${encodeURIComponent(String(redirectUri))}:${encodeURIComponent(String(storedRedirect))}:${Math.random()}`;
  await import(`../../src/js/entry-oauth-callback.js${cacheBust}`);
  // The callback's `import './api'` installs the real facade; override it
  // before the event fires so the handler observes our instrumented copy.
  window.PlexiAPI = api;
  globalThis.PlexiAPI = api;
  window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  return { body, statusEl, window, tokenSetCalls };
}

// A same-origin URL whose pathname starts with a second slash normalizes to a
// protocol-relative value. If that reaches the server's Location header the
// browser treats it as a cross-origin navigation (open redirect).
test('protocol-relative redirect built from a same-origin URL is rejected', async () => {
  const { body } = await runCallback({ redirectUri: `${ORIGIN}//evil.example/phish` });
  assert.ok(body);
  assert.equal(body.redirect_uri, FALLBACK);
  assert.doesNotMatch(body.redirect_uri, /evil\.example/i);
});

test('backslash-normalized protocol-relative redirect is rejected', async () => {
  const { body } = await runCallback({ redirectUri: `${ORIGIN}/\\evil.example/phish` });
  assert.ok(body);
  assert.equal(body.redirect_uri, FALLBACK);
});

test('a stored protocol-relative redirect is rejected too', async () => {
  const { body } = await runCallback({ storedRedirect: `${ORIGIN}//evil.example/phish` });
  assert.ok(body);
  assert.equal(body.redirect_uri, FALLBACK);
});

test('ordinary same-origin paths are still preserved', async () => {
  const { body } = await runCallback({ redirectUri: `${ORIGIN}/app.html?next=/settings` });
  assert.ok(body);
  assert.equal(body.redirect_uri, '/app.html?next=/settings');
});

// The bearer session token must never be copied into the X-API-Access-Token
// slot, which is reserved for a distinct credential class.
test('session token is not copied into the API access-token slot', async () => {
  const { tokenSetCalls, window } = await runCallback();
  assert.deepEqual(tokenSetCalls, [null], 'only a clear(null) may target the access-token slot');
  assert.equal(window.PlexiAPI.token, 'test-token');
});

test('login authorization URL validator rejects embedded credentials and control chars', () => {
  const login = readFileSync(new URL('../../src/js/login.js', import.meta.url), 'utf8');
  assert.match(login, /if \(url\.username \|\| url\.password\) return false;/);
  assert.match(login, /code < 0x20 \|\| code === 0x7f/);
  assert.match(login, /window\.PlexiLogin = \{[^}]*isSafeRedirectUrl/);
});
