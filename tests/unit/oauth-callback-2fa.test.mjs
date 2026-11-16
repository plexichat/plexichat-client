import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const callback = fs.readFileSync(
  new URL('../../src/js/entry-oauth-callback.js', import.meta.url),
  'utf8',
);
const login = fs.readFileSync(new URL('../../src/js/login.js', import.meta.url), 'utf8');

// M1: a 2FA-protected account logs in via OAuth; the callback endpoint
// returns { status: "two_factor_required", challenge_token } instead of a
// session token. The callback used to ignore that shape and redirect to
// /app.html unauthenticated.

test('OAuth callback handles two_factor_required instead of redirecting unauthenticated', () => {
  assert.match(callback, /result\.status === 'two_factor_required'/);
});

test('the challenge token is parked in sessionStorage for the login page', () => {
  // Parked through the guarded helper: a raw sessionStorage write throws on a
  // browser that refuses storage, which loses the token *and* the redirect
  // back to the login page that would let the user finish signing in.
  assert.match(callback, /writeSessionStorage\('plexichat_oauth_challenge_token'/);
  assert.doesNotMatch(callback, /sessionStorage\.setItem\('plexichat_oauth_challenge_token'/);
  assert.match(callback, /result\.challenge_token/);
});

test('the callback sends the user to index.html (login page) for the 2FA step', () => {
  assert.match(callback, /window\.location\.href = '\/index\.html'/);
});

test('the login page resumes the OAuth 2FA step from the parked token', () => {
  assert.match(login, /plexichat_oauth_challenge_token/);
  assert.match(login, /showSection\("twofa-section"\)/);
  assert.match(login, /_challengeToken = oauthChallenge/);
});