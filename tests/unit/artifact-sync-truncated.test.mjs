import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const websocket = fs.readFileSync(new URL('../../src/js/websocket.js', import.meta.url), 'utf8');

// L36: the gateway omits oversized artifact payloads from the ARTIFACT_SYNC
// frame (snapshot_truncated: true) so N concurrent late joins do not push
// N x 1MB frames. The client must fall back to fetching the artifact body
// over REST and feed it to the same handleRemoteSync handlers.

test('ARTIFACT_SYNC handler consults snapshot_truncated flag', () => {
  assert.match(websocket, /d\.snapshot_truncated/);
});

test('truncated snapshots are re-fetched via PlexiAPI.getArtifact', () => {
  assert.match(websocket, /window\.PlexiAPI\.getArtifact\(artifactId\)/);
});

test('the fetched payload is unwrapped and fed to the same handlers', () => {
  // Envelope ({ artifact }) and flat shapes are both accepted.
  assert.match(websocket, /resp\.artifact/);
  assert.match(websocket, /fetched\.payload/);
  assert.match(websocket, /handleRemoteSync\(artifactId, snapshot/);
});

test('sync frames without the flag still apply the inline snapshot', () => {
  // The fallback must not run for normal (non-truncated) syncs.
  const flagBlock = websocket.indexOf('snapshot_truncated');
  assert.ok(flagBlock !== -1, 'flag handling block present');
  // The inline snapshot path still exists for the non-truncated branch.
  assert.match(websocket, /applySync\(inlineSnapshot\);/);
});

test('the frame top-level rev is threaded into the snapshot for editors', () => {
  // Migration 002 moved the authoritative revision to the artifacts.rev
  // column, carried at the TOP level of the ARTIFACT_SYNC frame. The client
  // must merge it into the snapshot so handleRemoteSync restores the rev
  // chain even when the payload omits one.
  assert.match(websocket, /typeof d\.rev === 'number'/);
  assert.match(websocket, /snapshot\.rev == null/);
  assert.match(websocket, /Object\.assign\(\{\}, snapshot, \{ rev: d\.rev \}\)/);
});

test('REST-fetched truncated snapshots carry the response top-level rev', () => {
  // The REST artifact response also carries rev at the top level; the
  // truncated-sync fetch path must forward it instead of dropping it.
  assert.match(websocket, /typeof fetched\.rev === 'number'/);
  const fetchBlock = websocket.indexOf('window.PlexiAPI.getArtifact(artifactId)');
  assert.ok(fetchBlock !== -1);
  assert.ok(websocket.indexOf('fetched.rev', fetchBlock) > fetchBlock);
});

test('ARTIFACT_OP_REJECTED (opcode 68) is declared in the opcode map', () => {
  // The gateway drops stale edit ops and echoes them via opcode 68; the
  // client must recognise the frame or it silently ignores the rejection.
  assert.match(websocket, /ARTIFACT_OP_REJECTED: 68/);
});

test('ARTIFACT_OP_REJECTED frames are routed to the editor handler', () => {
  const rejBlock = websocket.indexOf('WS_OPCODES.ARTIFACT_OP_REJECTED');
  assert.ok(rejBlock !== -1, 'rejection case present');
  const route = websocket.indexOf('handleRemoteRejected', rejBlock);
  assert.ok(route !== -1 && route > rejBlock, 'frame routed to the editor');
  // Guard: the frame must be routed like other artifact frames, only when
  // an artifact id is present.
  assert.match(websocket, /artifactId != null &&/);
});