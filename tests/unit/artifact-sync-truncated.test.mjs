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