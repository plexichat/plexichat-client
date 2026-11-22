// A "safe fetch target" that is computed and then ignored is no gate at all.
// downloadDataExport() used to run the URL through prepareFetch() (which strips
// bearer/session credentials from cross-origin targets) but then hand the
// ORIGINAL headers + credentials:"include" to fetch(). Pin that the sanitized
// fragments are actually used, that request IDs cannot rewrite the URL path,
// and that a server-supplied download filename cannot carry a directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://app.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const { state } = await import('../../src/js/api/state.js');
const { downloadDataExport } = await import('../../src/js/api/users.js');

function fakeResponse(headersInit = {}) {
  return {
    ok: true,
    status: 200,
    headers: new Headers(headersInit),
    blob: async () => new Blob(['export']),
  };
}

async function callWithFetch(baseUrl, requestId, headersInit = {}) {
  const saved = {
    baseUrl: state.baseUrl,
    token: state.token,
    accessToken: state.accessToken,
    fetch: globalThis.fetch,
  };
  state.baseUrl = baseUrl;
  state.token = 'BEARER_SECRET';
  state.accessToken = 'SESSION_SECRET';
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), init };
    return fakeResponse(headersInit);
  };
  try {
    const result = await downloadDataExport(requestId);
    return { result, seen };
  } finally {
    state.baseUrl = saved.baseUrl;
    state.token = saved.token;
    state.accessToken = saved.accessToken;
    globalThis.fetch = saved.fetch;
  }
}

test('cross-origin export target never receives bearer or session credentials', async () => {
  const { result, seen } = await callWithFetch('https://evil.example/api/v1', '42');
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.ok(seen, 'fetch must be called');
  assert.match(seen.url, /^https:\/\/evil\.example\//);
  assert.equal(seen.init.credentials, 'omit', 'cookies must not follow a cross-origin export');
  assert.equal(seen.init.headers.Authorization, undefined, 'bearer token leaked cross-origin');
  assert.equal(seen.init.headers['X-API-Access-Token'], undefined, 'session token leaked cross-origin');
});

test('same-origin export keeps legitimate credentials', async () => {
  const { seen } = await callWithFetch('https://app.example/api/v1', '42');
  assert.equal(seen.init.credentials, 'include');
  assert.equal(seen.init.headers.Authorization, 'Bearer BEARER_SECRET');
  assert.equal(seen.init.headers['X-API-Access-Token'], 'SESSION_SECRET');
});

test('request id is path-encoded so it cannot rewrite the endpoint', async () => {
  const { seen } = await callWithFetch('https://app.example/api/v1', '42/../../admin?x=1#y');
  assert.ok(
    seen.url.includes('/data-export/42%2F..%2F..%2Fadmin%3Fx%3D1%23y/download'),
    `unexpected URL: ${seen.url}`,
  );
});

test('download filename from Content-Disposition is reduced to a basename', async () => {
  const traversal = await callWithFetch('https://app.example/api/v1', '42', {
    'Content-Disposition': 'attachment; filename="../../etc/passwd"',
  });
  assert.equal(traversal.result.filename, 'passwd');

  const windows = await callWithFetch('https://app.example/api/v1', '42', {
    'Content-Disposition': 'attachment; filename="..\\..\\secrets.txt"',
  });
  assert.equal(windows.result.filename, 'secrets.txt');

  const plain = await callWithFetch('https://app.example/api/v1', '42', {
    'Content-Disposition': 'attachment; filename="report-2026.json"',
  });
  assert.equal(plain.result.filename, 'report-2026.json');
});
