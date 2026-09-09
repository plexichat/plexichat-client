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
  assert.match(editor, /navigator\.clipboard\.writeText\(text\)/);
  assert.match(editor, /document\.execCommand\("copy"\)/);
});

test('the conflict bar is cleared on open, close, and successful save', () => {
  // markSaved resolves the conflict (editor matches the persisted rev) and
  // open/close reset the stash so a stale bar never lingers.
  assert.match(editor, /hideConflictBar\(\)/);
  const markSaved = editor.indexOf('function markSaved');
  const hideInMarkSaved = editor.indexOf('hideConflictBar();', markSaved);
  assert.ok(hideInMarkSaved !== -1, 'markSaved clears the conflict bar');
});