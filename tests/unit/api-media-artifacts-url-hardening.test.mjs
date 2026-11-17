// Residual hardening for the media / artifact API modules.
//
// 1. Every endpoint segment / query value built from a caller-supplied id in
//    media.js must be encoded. A raw `../../admin?x=1#y` id would otherwise be
//    normalized by `new URL()` into a *different* same-origin endpoint (path
//    traversal + query/fragment injection). artifacts.js/users.js already do
//    this; media.js was left behind.
//
// 2. Content-Disposition is derived data. exportArtifact() feeds the parsed
//    filename straight into `anchor.download`, so a compromised/MITM'd server
//    can inject a path (`../../etc/passwd`). users.js already reduces such
//    names to a safe basename via sanitizeDownloadFilename; exportArtifact
//    must do the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://app.example/index.html' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
localStorage.clear();
sessionStorage.clear();

const { state } = await import('../../src/js/api/state.js');
const media = await import('../../src/js/api/media.js');
const { exportArtifact } = await import('../../src/js/api/artifacts.js');

const SAVED = {
  baseUrl: state.baseUrl,
  token: state.token,
  accessToken: state.accessToken,
  fetch: globalThis.fetch,
  PlexiAPI: window.PlexiAPI,
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

function installFetch(result = { success: true }) {
  let captured = null;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => result,
      blob: async () => new Blob(['x']),
    };
  };
  return () => captured;
}

function setup() {
  state.baseUrl = 'https://app.example/api/v1';
  state.token = 'secret-bearer';
  state.accessToken = 'secret-mirror';
}

test('media endpoint ids are encoded so they cannot rewrite the request path', async () => {
  setup();
  const HOSTILE = '42/../../admin?x=1#y';
  const encoded = encodeURIComponent(HOSTILE);

  const cases = [
    {
      name: 'checkHashStatus',
      call: () => media.checkHashStatus(HOSTILE),
      expected: `/media/hash/${encoded}/status`,
    },
    {
      name: 'completeUploadSession',
      call: () => media.completeUploadSession(HOSTILE),
      expected: `/media/upload/complete/${encoded}`,
    },
    {
      name: 'cancelUploadSession',
      call: () => media.cancelUploadSession(HOSTILE),
      expected: `/media/upload/session/${encoded}`,
    },
    {
      name: 'uploadAttachment',
      call: () => media.uploadAttachment(HOSTILE, new Blob(['x'])),
      expected: `/channels/${encoded}/attachments`,
    },
    {
      name: 'uploadServerIcon',
      call: () => media.uploadServerIcon(HOSTILE, new Blob(['x'])),
      expected: `/servers/${encoded}/icon`,
    },
  ];

  for (const { name, call, expected } of cases) {
    const getCaptured = installFetch();
    await call();
    const captured = getCaptured();
    assert.ok(captured, `${name}: fetch must be called`);
    assert.ok(
      captured.url.includes(expected),
      `${name}: expected encoded id in ${captured.url}`,
    );
    assert.equal(
      captured.url.includes('/admin?x=1'),
      false,
      `${name}: hostile id rewrote the path/query: ${captured.url}`,
    );
  }
});

test('uploadChunk encodes session id and query values', async () => {
  setup();
  const getCaptured = installFetch();
  await media.uploadChunk('42/../../admin#x', 3, new ArrayBuffer(2), 'sum&evil=1#y');
  const captured = getCaptured();
  assert.ok(captured, 'fetch must be called');
  assert.ok(
    captured.url.includes(`/media/upload/chunk/${encodeURIComponent('42/../../admin#x')}?`),
    `session id must be encoded: ${captured.url}`,
  );
  assert.ok(
    captured.url.includes('chunk_index=3'),
    `chunk index must survive: ${captured.url}`,
  );
  assert.ok(
    captured.url.includes(`chunk_checksum=${encodeURIComponent('sum&evil=1#y')}`),
    `checksum must be encoded: ${captured.url}`,
  );
  assert.equal(
    captured.url.includes('evil=1'),
    false,
    `checksum injected a query parameter: ${captured.url}`,
  );
});

test('exportArtifact reduces a server-supplied filename to a safe basename', async () => {
  window.PlexiAPI = { baseUrl: 'https://app.example/api/v1', token: 'secret-bearer' };
  state.baseUrl = 'https://app.example/api/v1';
  URL.createObjectURL = () => 'blob:https://app.example/uuid';
  URL.revokeObjectURL = () => {};

  async function exportWith(disposition) {
    let captured = null;
    globalThis.fetch = async (url, options) => {
      captured = { url: String(url), options };
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name === 'Content-Disposition' ? disposition : null) },
        blob: async () => new Blob(['x']),
      };
    };
    const result = await exportArtifact('42', 'html');
    return { result, captured };
  }

  const unix = await exportWith('attachment; filename="../../etc/passwd"');
  assert.equal(unix.result.error, undefined, JSON.stringify(unix.result));
  assert.equal(unix.result.filename, 'passwd');

  const win = await exportWith('attachment; filename="..\\..\\secrets.txt"');
  assert.equal(win.result.filename, 'secrets.txt');

  const plain = await exportWith('attachment; filename="report-2026.html"');
  assert.equal(plain.result.filename, 'report-2026.html');
});

test.after(() => {
  state.baseUrl = SAVED.baseUrl;
  state.token = SAVED.token;
  state.accessToken = SAVED.accessToken;
  globalThis.fetch = SAVED.fetch;
  window.PlexiAPI = SAVED.PlexiAPI;
  URL.createObjectURL = SAVED.createObjectURL;
  URL.revokeObjectURL = SAVED.revokeObjectURL;
});
