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

test('the editor restores its rev from payload.rev on open', () => {
  assert.match(editor, /payload\.rev != null \? payload\.rev : artifact\.rev/);
  assert.match(editor, /state\.rev = state\.baseRev = artifactRev\(state\.artifact\)/);
});

test('autosave detects the 409 stale-revision response', () => {
  assert.match(editor, /Number\(res\.error\.code\) === 409/);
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