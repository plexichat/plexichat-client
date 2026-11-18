/**
 * Regression tests for the chunked-upload plan boundary in api/media.js.
 *
 * chunk_size / total_chunks come from the /media/upload/session response and
 * used to drive smartUpload's loop verbatim. A hostile or broken session
 * ("chunk_size": 1, "total_chunks": 1e9) pinned the tab with a billion
 * slice/hash/POST iterations. The plan must be bounded and must actually
 * describe the local file before any work is performed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const media = await import('../../src/js/api/media.js');

const FILE_SIZE = 20 * 1024 * 1024; // above the 5 MiB chunk threshold

test('accepts a well-formed, bounded upload session', () => {
  const plan = media.normalizeUploadPlan(
    { session_id: 'sess-123', chunk_size: 5 * 1024 * 1024, total_chunks: 4 },
    FILE_SIZE,
  );
  assert.deepEqual(plan, {
    sessionId: 'sess-123',
    chunkSize: 5 * 1024 * 1024,
    totalChunks: 4,
  });
});

test('rejects an unbounded or over-cap server-supplied chunk count', () => {
  assert.equal(media.normalizeUploadPlan(
    { session_id: 's', chunk_size: 1, total_chunks: 1e9 }, FILE_SIZE,
  ), null);
  assert.equal(media.normalizeUploadPlan(
    { session_id: 's', chunk_size: 1024, total_chunks: media.MAX_UPLOAD_CHUNKS + 1 }, FILE_SIZE,
  ), null);
});

test('rejects malformed chunk sizes, counts and unsafe session ids', () => {
  const cases = [
    null,
    undefined,
    {},
    { session_id: 's', chunk_size: 0, total_chunks: 1 },
    { session_id: 's', chunk_size: -5, total_chunks: 1 },
    { session_id: 's', chunk_size: 1.5, total_chunks: 1 },
    { session_id: 's', chunk_size: media.MAX_CHUNK_BYTES + 1, total_chunks: 1 },
    { session_id: 's', chunk_size: 1024, total_chunks: 0 },
    { session_id: 's', chunk_size: 1024, total_chunks: -1 },
    { session_id: 's', chunk_size: 1024, total_chunks: 1.5 },
    { session_id: '', chunk_size: 1024, total_chunks: 1 },
    { session_id: 'x'.repeat(media.MAX_UPLOAD_SESSION_ID_CHARS + 1), chunk_size: 1024, total_chunks: 1 },
    // Count larger than ceil(fileSize / chunkSize) walks past EOF.
    { session_id: 's', chunk_size: 8 * 1024 * 1024, total_chunks: 4 },
  ];
  for (const session of cases) {
    assert.equal(media.normalizeUploadPlan(session, FILE_SIZE), null, JSON.stringify(session) || String(session));
  }
  // Invalid local file size is also refused.
  assert.equal(media.normalizeUploadPlan(
    { session_id: 's', chunk_size: 1024, total_chunks: 1 }, NaN,
  ), null);
});

test('exports sane hard bounds', () => {
  assert.ok(media.MAX_CHUNK_BYTES > 0 && media.MAX_CHUNK_BYTES <= 128 * 1024 * 1024);
  assert.ok(media.MAX_UPLOAD_CHUNKS > 0 && media.MAX_UPLOAD_CHUNKS <= 100000);
  assert.ok(media.MAX_UPLOAD_SESSION_ID_CHARS > 0 && media.MAX_UPLOAD_SESSION_ID_CHARS <= 4096);
});
