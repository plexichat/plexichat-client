/**
 * Scalar regression for chunked media uploads in api/media.js.
 *
 * smartUpload already holds each `file.slice()` Blob (and its ArrayBuffer for
 * the SHA-256 checksum). uploadChunk used to re-wrap the bytes in
 * `new Blob([chunkData])`, materialising a second full copy of every chunk
 * (up to MAX_CHUNK_BYTES = 64 MiB) before the request was even sent. A Blob can
 * go into FormData as-is; only raw buffers need wrapping.
 *
 * No DOM deep-diff: we count Blob constructions and assert body sizes.
 */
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

const RealBlob = globalThis.Blob;
const SAVED = {
  baseUrl: state.baseUrl,
  token: state.token,
  accessToken: state.accessToken,
  fetch: globalThis.fetch,
};

function setupState() {
  state.baseUrl = 'https://app.example/api/v1';
  state.token = 'secret-bearer';
  state.accessToken = 'secret-mirror';
}

/**
 * Replace the global Blob constructor with a counting proxy for the duration
 * of one test. `instanceof Blob` keeps working because the proxy forwards the
 * target's prototype.
 */
function countBlobConstructions() {
  let constructed = 0;
  globalThis.Blob = new Proxy(RealBlob, {
    construct(target, args) {
      constructed += 1;
      return Reflect.construct(target, args);
    },
  });
  return {
    get constructed() {
      return constructed;
    },
    reset() {
      constructed = 0;
    },
    restore() {
      globalThis.Blob = RealBlob;
    },
  };
}

/** Queue one response per fetch; captures each request's body. */
function installFetch(responses) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: options && options.body });
    const next = responses.length > 1 ? responses.shift() : responses[0];
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => next,
      blob: async () => new RealBlob(['x']),
    };
  };
  return calls;
}

test('uploadChunk reuses a Blob body and wraps a raw buffer exactly once', async () => {
  setupState();
  const calls = installFetch([{ success: true, progress_percent: 50, is_complete: false }]);
  const counter = countBlobConstructions();
  try {
    const chunk = new RealBlob([new Uint8Array(64)]);
    counter.reset();
    await media.uploadChunk('sess-1', 0, chunk, 'sum');
    assert.equal(counter.constructed, 0, 'a Blob chunk must not be copied into a second Blob');
    assert.equal(calls.at(-1).body.get('file').size, 64);

    counter.reset();
    await media.uploadChunk('sess-1', 1, new Uint8Array(32).buffer, null);
    assert.equal(counter.constructed, 1, 'raw bytes are wrapped exactly once');
    assert.equal(calls.at(-1).body.get('file').size, 32);
  } finally {
    counter.restore();
  }
});

test('a multi-chunk upload constructs no extra chunk Blobs', async () => {
  setupState();
  const CHUNK = 2 * 1024 * 1024;
  const TOTAL_CHUNKS = 3;
  const FILE_SIZE = CHUNK * TOTAL_CHUNKS; // 6 MiB: above the 5 MiB chunk threshold
  const bytes = new Uint8Array(FILE_SIZE);
  const file = {
    name: 'big.bin',
    type: 'application/octet-stream',
    size: FILE_SIZE,
    slice(start, end) {
      return new RealBlob([bytes.subarray(start, end)]);
    },
  };
  const calls = installFetch([
    { session_id: 'sess-42', chunk_size: CHUNK, total_chunks: TOTAL_CHUNKS },
    { success: true, progress_percent: 33, is_complete: false },
    { success: true, progress_percent: 66, is_complete: false },
    { success: true, progress_percent: 100, is_complete: true },
    { url: '/media/out.bin', attachment_id: 'att-1' },
  ]);
  const counter = countBlobConstructions();
  try {
    const uploaded = [];
    const result = await media.smartUpload(file, (p) => uploaded.push(p.uploaded));
    assert.equal(result.error, undefined, JSON.stringify(result));
    assert.equal(result.chunked, true);
    assert.deepEqual(uploaded, [1, 2, 3]);
    assert.equal(calls.length, 1 + TOTAL_CHUNKS + 1);
    assert.equal(counter.constructed, 0, 'every chunk is sent as the sliced Blob');
    for (const call of calls.slice(1, 1 + TOTAL_CHUNKS)) {
      assert.equal(call.body.get('file').size, CHUNK);
    }
  } finally {
    counter.restore();
  }
});

test.after(() => {
  state.baseUrl = SAVED.baseUrl;
  state.token = SAVED.token;
  state.accessToken = SAVED.accessToken;
  globalThis.fetch = SAVED.fetch;
});
