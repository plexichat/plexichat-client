// Regression: API-layer session teardown is the single funnel for both
// explicit PlexiAPI.logout() and the 401 sign-out in request(). It used to
// clear only the access-token mirror and the API cache, leaving legacy
// session-token keys in localStorage and the parked OAuth challenge / PKCE
// verifier in sessionStorage - script-readable credentials retained after
// logout. Pin that every credential-bearing storage key is wiped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://host/app.html' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
  value: window.navigator,
  configurable: true,
});

const core = await import('../../src/js/api/core.js');
const { logout } = await import('../../src/js/api/auth.js');

const CREDENTIAL_KEYS = [
  ['localStorage', 'plexichat-token'],
  ['localStorage', 'plexichat_token'],
  ['localStorage', 'plexichat_user'],
  ['localStorage', 'plexichat_api_access_token'],
  ['sessionStorage', 'plexichat_api_access_token'],
  ['sessionStorage', 'plexichat_oauth_challenge_token'],
  ['sessionStorage', 'plexichat_oauth_code_verifier'],
];

function seedCredentials() {
  for (const [area, key] of CREDENTIAL_KEYS) {
    globalThis[area].setItem(key, 'secret-credential-value');
  }
}

function assertCredentialsCleared(context) {
  for (const [area, key] of CREDENTIAL_KEYS) {
    assert.equal(globalThis[area].getItem(key), null, `${context}: ${area}:${key} must be cleared`);
  }
}

test('clearSessionState() wipes credential keys from both storage areas', () => {
  seedCredentials();
  core.clearSessionState();
  assertCredentialsCleared('clearSessionState');
});

test('explicit logout() wipes credential keys from both storage areas', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ status: 'success' }),
  });
  core._setAccessToken('stale-api-access-token');
  seedCredentials();
  await logout();
  assert.equal(core.getToken(), null, 'bearer cleared after logout');
  assertCredentialsCleared('logout');
});
