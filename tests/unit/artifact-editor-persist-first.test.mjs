import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const editor = fs.readFileSync(
  new URL('../../src/js/artifact-editor.js', import.meta.url),
  'utf8',
);

// L45: autosave() broadcast the ARTIFACT_OP over the WebSocket BEFORE the
// REST PUT committed. Peers applied a rev that was not yet durable, so a
// concurrent REST write could be clobbered on reload (lost update). The fix
// persists first and only fans the op out once the write is committed.

test('autosave persists via REST before broadcasting the WS op', () => {
  const persistBlock = editor.indexOf('window.PlexiAPI.updateArtifact');
  const broadcastBlock = editor.indexOf('window.WebSocketManager.sendArtifactOp');
  assert.ok(persistBlock !== -1, 'REST updateArtifact call present');
  assert.ok(broadcastBlock !== -1, 'WS sendArtifactOp call present');
  assert.ok(
    persistBlock < broadcastBlock,
    'REST write must be awaited before the WS op is broadcast',
  );
});

test('the WS op is not broadcast when the REST write fails', () => {
  // The error path must return before reaching sendArtifactOp, keeping the
  // editor dirty so the edit is retried rather than advertised as committed.
  const errorGuard = editor.indexOf('res && res.error');
  const broadcastBlock = editor.indexOf('window.WebSocketManager.sendArtifactOp');
  assert.ok(errorGuard !== -1, 'REST error branch present');
  assert.ok(errorGuard < broadcastBlock, 'error branch returns before broadcast');
  assert.match(editor, /do NOT broadcast an op/);
  assert.match(editor, /Stay dirty so the edit is retried/);
});

test('the saved marker is only set after a successful persist', () => {
  // markSaved must follow the sendArtifactOp block, i.e. the success path of
  // the REST write and its broadcast. The rev committed is the durable one
  // (server echo preferred over the locally-computed nextRev).
  const markSaved = editor.indexOf('markSaved(durableRev)');
  const broadcastBlock = editor.indexOf('window.WebSocketManager.sendArtifactOp');
  assert.ok(markSaved !== -1 && broadcastBlock !== -1);
  assert.ok(broadcastBlock < markSaved, 'broadcast happens before markSaved');
});