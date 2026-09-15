import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const websocket = fs.readFileSync(new URL('../../src/js/websocket.js', import.meta.url), 'utf8');
const apiArtifacts = fs.readFileSync(new URL('../../src/js/api/artifacts.js', import.meta.url), 'utf8');
const artifactEditor = fs.readFileSync(new URL('../../src/js/artifact-editor.js', import.meta.url), 'utf8');

// M43: snowflake artifact IDs exceed Number.MAX_SAFE_INTEGER (2^53). Any
// Number()/parseInt() conversion on the WS path silently corrupts large IDs
// (e.g. "9007199254740993" -> 9007199254740992). IDs must travel as exact
// strings end-to-end and be compared via String().

// --- Behavioral: the WS transport (JSON) preserves exact string IDs --------

test('large snowflake ID round-trips as a string through WS encode/decode', () => {
  const id = '9007199254740993'; // 2^53 + 1, not representable as a double
  const frame = JSON.stringify({ op: 62, d: { artifact_id: String(id), op: { op_type: 'edit' } } });
  const decoded = JSON.parse(frame);
  assert.equal(typeof decoded.d.artifact_id, 'string');
  assert.equal(decoded.d.artifact_id, id);
});

test('Number() demonstrably corrupts the same snowflake (why String is required)', () => {
  const id = '9007199254740993';
  assert.notEqual(String(Number(id)), id);
  assert.equal(String(Number(id)), '9007199254740992');
  assert.equal(String(id), id);
});

test('string-compared IDs match across numeric/string shapes without conversion', () => {
  const wireId = '9007199254740993';
  // Legacy payloads parsed as doubles lose the low bit; build the numeric
  // shape via Number(string) to avoid writing an imprecise literal.
  const localNumericShape = Number('9007199254740993');
  assert.equal(String(localNumericShape), '9007199254740992');
  // Exact-string identity holds; anything routed through Number() does not.
  assert.ok(String(wireId) === String('9007199254740993'));
  assert.ok(String(wireId) !== String(Number(wireId)));
});

// --- Static pins: websocket.js never converts artifact/workbook IDs ---------

test('websocket.js has no Number()/parseInt() conversions of artifact IDs', () => {
  assert.doesNotMatch(websocket, /Number\(\s*artifact/i);
  assert.doesNotMatch(websocket, /parseInt\([^)]*artifact/i);
  assert.doesNotMatch(websocket, /Number\(\s*workbook/i);
  assert.doesNotMatch(websocket, /parseInt\([^)]*workbook/i);
});

test('websocket.js sends artifact IDs as exact strings', () => {
  assert.match(websocket, /artifact_id: String\(artifactId\)/);
  assert.match(websocket, /workbook_id: String\(workbookId\)/);
});

test('websocket.js compares client identity as strings (own-echo guard)', () => {
  assert.match(websocket, /String\(op\.client_id\) === String\(this\.clientId\)/);
});

test('websocket.js typing indicators carry channel IDs as strings', () => {
  assert.match(websocket, /channel_id: String\(channelId\)/);
});

// --- Static pins: editors compare remote frame IDs via String() ------------

test('artifact-editor handlers compare frame IDs via String()', () => {
  assert.match(artifactEditor, /String\(artifactId\) !== String\(state\.artifactId\)/);
});

// --- Static pins: REST artifact URLs keep exact-string IDs ------------------

test('api/artifacts.js builds artifact URLs from exact-string IDs', () => {
  assert.match(apiArtifacts, /encodeURIComponent\(String\(id\)\)/);
  assert.doesNotMatch(apiArtifacts, /Number\(\s*id\s*\)/);
  assert.doesNotMatch(apiArtifacts, /parseInt\(\s*id/);
});
