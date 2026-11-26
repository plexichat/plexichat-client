import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const editor = fs.readFileSync(
  new URL('../../src/js/artifact-editor.js', import.meta.url),
  'utf8',
);

// Server-side rev guard: the PATCH route now rejects writes whose payload.rev
// is not strictly newer than the persisted one (409). The editor must (a)
// restore the durable rev from payload.rev on open so its rev chain continues
// across sessions instead of restarting at 0, and (b) handle a 409 by
// re-fetching and re-basing instead of retrying a stale rev forever.

test('the editor restores its rev from the top-level column rev on open', () => {
  // Migration 002 moved the authoritative revision to the artifacts.rev
  // column; REST responses and sync frames carry it at the top level, with
  // the payload-carried rev only a legacy fallback.
  assert.match(editor, /artifact\.rev != null \? artifact\.rev : payload\.rev/);
  assert.match(editor, /state\.rev = state\.baseRev = artifactRev\(state\.artifact\)/);
});

test('autosave detects the 409 stale-revision response', () => {
  assert.match(editor, /Number\(res\.error\.code\) === 409/);
});

test('autosave sends the top-level expected rev for the atomic column guard', () => {
  // body.rev is the CURRENT rev the write is based on; the server only
  // commits while the column still matches and bumps it by one atomically.
  const updateBlock = editor.indexOf('window.PlexiAPI.updateArtifact');
  assert.ok(updateBlock !== -1);
  const revArg = editor.indexOf('rev: state.rev,', updateBlock);
  assert.ok(revArg !== -1 && revArg < updateBlock + 900, 'top-level rev: state.rev sent');
});

test('the broadcast op rev is taken from the server echo when present', () => {
  assert.match(editor, /durableRev/);
  assert.match(editor, /res\.rev/);
  assert.match(editor, /broadcastPayload/);
  assert.match(editor, /sendArtifactOp\(\s*state\.artifactId,\s*"edit",\s*broadcastPayload/);
});

test('on 409 the editor re-fetches the artifact to re-base', () => {
  const guardBlock = editor.indexOf('Number(res.error.code) === 409');
  assert.ok(guardBlock !== -1, '409 branch present');
  const refetch = editor.indexOf('window.PlexiAPI.getArtifact(state.artifactId)');
  assert.ok(refetch !== -1 && refetch > guardBlock, '409 branch re-fetches the artifact');
});

test('a 409 whose persisted content matches the write is acknowledged as saved', () => {
  assert.match(editor, /freshContent === currentContent\(\)/);
  assert.match(editor, /markSaved\(freshRev\)/);
});

test('a genuinely newer persisted revision is applied with a conflict toast', () => {
  assert.match(editor, /applyRemoteContent\(freshContent, freshRev, freshPayload\.language, null\)/);
  assert.match(editor, /conflicted with a newer revision and was not saved/);
  assert.match(editor, /"warning"/);
});

test('the unsaved version is stashed and recoverable via the conflict bar', () => {
  // Before applying the newer remote content, the editor stashes the local
  // text and shows the "Copy my version" recovery bar so the user's work is
  // not silently lost to last-write-wins.
  const stashBlock = editor.indexOf('state.conflictCopy = currentContent()');
  assert.ok(stashBlock !== -1, 'conflict text stashed before overwrite');
  const applyBlock = editor.indexOf('applyRemoteContent(freshContent, freshRev');
  assert.ok(stashBlock < applyBlock, 'stash happens before the remote overwrite');
  assert.match(editor, /showConflictBar\(\)/);
  assert.match(editor, /MODAL_ID \+ "-conflict-copy"/);
  // The copy is delegated to the shared helper, which reports the real
  // outcome and (unlike the old inline code) carries the legacy fallback.
  assert.match(editor, /\.copyToClipboard\(/);
  assert.match(editor, /Your unsaved version copied to the clipboard\./);
});

test('a save that a conflict or error dropped is never reported as saved', () => {
  // ``markSaved`` clears ``state.dirty`` only on a durable write; the manual
  // save toast must be gated on it, otherwise a 409 conflict shows both the
  // conflict warning and an "Artifact saved." success.
  const manualSave = editor.indexOf('async function manualSave');
  assert.ok(manualSave !== -1, 'manualSave present');
  assert.match(editor, /!state\.dirty[\s\S]{0,80}Artifact saved\./);
});

test('the conflict bar is cleared on open, close, and successful save', () => {
  // markSaved resolves the conflict (editor matches the persisted rev) and
  // open/close reset the stash so a stale bar never lingers.
  assert.match(editor, /hideConflictBar\(\)/);
  const markSaved = editor.indexOf('function markSaved');
  const hideInMarkSaved = editor.indexOf('hideConflictBar();', markSaved);
  assert.ok(hideInMarkSaved !== -1, 'markSaved clears the conflict bar');
});

test('the editor exposes a handler for ARTIFACT_OP_REJECTED frames', () => {
  // The gateway drops a stale edit op (opcode 68) and echoes it back; the
  // editor must re-fetch and re-base instead of believing its op landed.
  assert.match(editor, /handleRemoteRejected/);
  assert.match(editor, /rejectedRev < state\.rev/);
});

test('the rejected-op handler only reacts to this tab own client_id', () => {
  // The frame echoes the offending op; rejections of other tabs' ops must
  // be ignored (that tab resolves its own conflict).
  assert.match(editor, /String\(op\.client_id\) !== String\(wsClientId\)/);
  assert.match(editor, /return;/);
});

test('the rejected-op handler re-fetches and re-bases like the 409 path', () => {
  const rejBlock = editor.indexOf('async function handleRemoteRejected');
  assert.ok(rejBlock !== -1, 'rejected handler present');
  const fetch = editor.indexOf('window.PlexiAPI.getArtifact', rejBlock);
  assert.ok(fetch !== -1 && fetch > rejBlock, 'rejects re-fetch the artifact');
  const apply = editor.indexOf('applyRemoteContent(freshContent, freshRev', rejBlock);
  assert.ok(apply !== -1 && apply > fetch, 'rejects apply the fetched revision');
  assert.match(editor, /state\.conflictCopy = currentContent\(\)/);
});

test('the rejected-op handler is exposed on the editor interface', () => {
  assert.match(editor, /handleRemoteRejected,/);
});