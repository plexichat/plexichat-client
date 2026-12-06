// Regression tests for the OAuth authorization-URL gate in login.js.
//
// `startOAuth` hands the server-provided authorization URL straight to
// `window.location.href`. `isSafeRedirectUrl` is the only guard between a
// hostile server response and a javascript:/data: execution, an embedded-
// credential look-alike, or a protocol-relative / backslash open redirect.
// These tests execute the real validator from the source module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';

async function loadValidator() {
  const window = new Window({ url: `${ORIGIN}/login.html` });
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.location = window.location;
  globalThis.localStorage = window.localStorage;
  globalThis.sessionStorage = window.sessionStorage;
  globalThis.Notification = class {};
  await import(`../../src/js/login.js?case=${Math.random()}`);
  const validate = window.PlexiLogin?.isSafeRedirectUrl;
  assert.equal(typeof validate, 'function', 'login.js must export isSafeRedirectUrl');
  return validate;
}

test('legitimate absolute http(s) OAuth URLs are accepted', async () => {
  const isSafe = await loadValidator();
  const allowed = [
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&redirect_uri=https%3A%2F%2Fhost.example%2Foauth-callback.html',
    'https://github.com/login/oauth/authorize?client_id=abc&scope=read%3Auser',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=abc',
    'http://localhost:8000/auth/oauth/google/login?redirect_uri=x',
    'HTTPS://EXAMPLE.COM/Path?Query=1',
  ];
  for (const url of allowed) {
    assert.equal(isSafe(url), true, `expected allowed: ${url}`);
  }
});

test('protocol-relative //host URLs are rejected', async () => {
  const isSafe = await loadValidator();
  const attacks = [
    '//evil.example/phish',
    '//evil.example',
    '///evil.example/phish',
    '  //evil.example/phish  ',
    `${ORIGIN}//evil.example/phish`,
  ];
  for (const url of attacks) {
    assert.equal(isSafe(url), false, `expected rejected: ${url}`);
  }
});

test('backslash authority forms are rejected', async () => {
  const isSafe = await loadValidator();
  const attacks = [
    '\\evil.example/phish',
    '/\\evil.example/phish',
    '\\/evil.example/phish',
    'https:\\evil.example/phish',
    'https:/\\evil.example/phish',
    'https://evil.example\\@trusted.example/phish',
    'https://trusted.example/path\\..\\..\\evil',
  ];
  for (const url of attacks) {
    assert.equal(isSafe(url), false, `expected rejected: ${url}`);
  }
});

test('executable schemes are rejected', async () => {
  const isSafe = await loadValidator();
  const attacks = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
  ];
  for (const url of attacks) {
    assert.equal(isSafe(url), false, `expected rejected: ${url}`);
  }
});

test('embedded credentials are rejected', async () => {
  const isSafe = await loadValidator();
  const attacks = [
    'https://trusted.example@evil.example/phish',
    'https://user:pass@evil.example/phish',
    'https://evil.example@trusted.example/phish',
    'https://user@evil.example/',
  ];
  for (const url of attacks) {
    assert.equal(isSafe(url), false, `expected rejected: ${url}`);
  }
});

test('control characters are rejected', async () => {
  const isSafe = await loadValidator();
  const attacks = [
    'https://evil.example/\njavascript:alert(1)',
    'https://evil.example/\rX',
    'https://evil.example/\tX',
    'java\nscript:alert(1)',
    'https://evil.example/\x7f',
    'https://evil.example/\x00',
  ];
  for (const url of attacks) {
    assert.equal(isSafe(url), false, `expected rejected: ${JSON.stringify(url)}`);
  }
});

test('relative, empty and non-URL values are rejected', async () => {
  const isSafe = await loadValidator();
  const attacks = [
    '',
    '/app.html',
    'app.html',
    'https',
    'https:',
    null,
    undefined,
    123,
  ];
  for (const url of attacks) {
    assert.equal(isSafe(url), false, `expected rejected: ${String(url)}`);
  }
});
