// Regression: the OAuth callback consumes the authorization code/state from
// the query string and then navigates to /app.html. Without scrubbing, the
// code stays in the address bar, in browser history, and in the Referer of
// that navigation. The callback must call history.replaceState with a clean
// URL after reading the params but before any navigation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
const callbackSource = readFileSync(
  new URL('../../src/js/entry-oauth-callback.js', import.meta.url),
  'utf8',
);

test('callback source scrubs the query via replaceState before navigating', () => {
  assert.match(
    callbackSource,
    /window\.history\.replaceState\(null, "", window\.location\.origin \+ window\.location\.pathname\)/,
  );
  const readAt = callbackSource.indexOf('new URLSearchParams(window.location.search)');
  const scrubAt = callbackSource.indexOf('window.history.replaceState(null');
  const navAt = callbackSource.indexOf("window.location.href = '/app.html'");
  assert.ok(readAt >= 0 && scrubAt > readAt, 'scrub must follow parameter capture');
  assert.ok(navAt >= 0 && scrubAt < navAt, 'scrub must precede the redirect');
});

let seq = 0;
test('callback consumes the code but leaves no code/state in the URL', async () => {
  const params = new URLSearchParams({ code: 'oauth-code-xyz', state: 'st-123', provider: 'google' });
  const win = new Window({ url: `${ORIGIN}/oauth-callback.html?${params}` });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.location = win.location;
  globalThis.localStorage = win.localStorage;
  globalThis.sessionStorage = win.sessionStorage;
  globalThis.Notification = class {};

  const statusEl = win.document.createElement('div');
  statusEl.id = 'oauth-status';
  win.document.body.appendChild(statusEl);

  const replaceUrls = [];
  const nativeReplace = win.history.replaceState.bind(win.history);
  win.history.replaceState = (...args) => {
    replaceUrls.push(String(args[2]));
    return nativeReplace(...args);
  };

  let body = null;
  globalThis.fetch = async (_url, options) => {
    try { body = JSON.parse(options.body); } catch { /* not JSON */ }
    return { json: async () => ({ token: 'session-token' }) };
  };

  seq += 1;
  await import(`../../src/js/entry-oauth-callback.js?scrub=${seq}`);
  const api = { init() {}, _setAccessToken() {}, token: null };
  win.PlexiAPI = api;
  globalThis.PlexiAPI = api;
  win.document.dispatchEvent(new win.Event('DOMContentLoaded', { bubbles: true }));
  await new Promise((resolve) => { setTimeout(resolve, 40); });

  assert.equal(body?.code, 'oauth-code-xyz', 'the code must still reach the callback endpoint');
  assert.equal(body?.state, 'st-123', 'the state must still reach the callback endpoint');
  assert.ok(replaceUrls.length >= 1, 'history.replaceState must be called');
  assert.ok(
    replaceUrls.some((u) => u.startsWith(`${ORIGIN}/oauth-callback.html`)
      && !u.includes('code=') && !u.includes('state=') && !u.includes('oauth-code-xyz')),
    `expected a credential-free replaceState URL, got ${JSON.stringify(replaceUrls)}`,
  );
});
