import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const editor = fs.readFileSync(
  new URL('../../src/js/artifact-editor.js', import.meta.url),
  'utf8',
);

// M4: canEdit previously returned `true` when AppState.currentUser was
// missing — an unknown viewer was handed a full edit UI that the backend then
// rejected with 403 (edit-then-denied). The editor must fail closed: unknown
// viewer => read-only surface, with the server's permission check as the
// source of truth when the client cannot resolve the viewer.

test('canEdit fails closed when the current user is unknown', () => {
  const canEditStart = editor.indexOf('function canEdit(artifact) {');
  assert.ok(canEditStart !== -1, 'canEdit function present');
  const block = editor.slice(canEditStart, canEditStart + 600);
  // Unknown viewer must be read-only.
  assert.match(block, /if \(!me\) return false;/);
  // No fail-open `return true` for the missing-user branch.
  assert.doesNotMatch(block, /if \(!me\) return true/);
});

test('canEdit keeps the author and artifact.edit permission grants', () => {
  const canEditStart = editor.indexOf('function canEdit(artifact) {');
  const block = editor.slice(canEditStart, canEditStart + 900);
  assert.match(block, /author_id/);
  assert.match(block, /artifact\.edit/);
  assert.match(block, /return false;/);
});