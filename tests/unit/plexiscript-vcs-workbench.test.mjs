import test from 'node:test';
import assert from 'node:assert/strict';

import {
  toggleStaged,
  stageFiles,
  unstageFiles,
  partitionFiles,
  commitTargetFiles,
  diffStats,
  diffStatsLabel,
  stagingSummary,
} from '../../src/js/plexiscript/staging.js';
import {
  MAX_COMMIT_MESSAGE_LENGTH,
  validateCommitMessage,
  commitCounter,
  isOverLimit,
  commitSummary,
} from '../../src/js/plexiscript/commit-message-editor.js';

const FILES = [
  { id: 'a', name: 'app.js', content: 'a' },
  { id: 'b', name: 'utils.js', content: 'b' },
  { id: 'c', name: 'README.md', content: 'c' },
];

// ---- staging.js ----

test('toggleStaged, stageFiles and unstageFiles manage a unique id set', () => {
  let ids = toggleStaged([], 'a');
  ids = toggleStaged(ids, 'b');
  assert.deepEqual(ids, ['a', 'b']);
  ids = toggleStaged(ids, 'a');
  assert.deepEqual(ids, ['b']);
  ids = stageFiles(ids, ['c', 'b', '']);
  assert.deepEqual(ids, ['b', 'c']);
  assert.deepEqual(unstageFiles(ids, ['b']), ['c']);
});

test('partitionFiles splits the project by staged ids', () => {
  const parts = partitionFiles(FILES, ['b']);
  assert.deepEqual(parts.staged.map((f) => f.id), ['b']);
  assert.deepEqual(parts.unstaged.map((f) => f.id), ['a', 'c']);
});

test('commitTargetFiles uses staged files or falls back to all files', () => {
  assert.deepEqual(commitTargetFiles(FILES, ['b']).map((f) => f.id), ['b']);
  assert.deepEqual(commitTargetFiles(FILES, []).map((f) => f.id), ['a', 'b', 'c']);
});

test('diffStats and diffStatsLabel count diff ops', () => {
  const stats = diffStats([
    { type: 'add', line: 'x' },
    { type: 'add', line: 'y' },
    { type: 'del', line: 'z' },
    { type: 'ctx', line: 'q' },
  ]);
  assert.deepEqual(stats, { adds: 2, dels: 1, context: 1 });
  assert.equal(diffStatsLabel(stats), '+2 / -1');
});

test('stagingSummary reports both section counts', () => {
  assert.equal(stagingSummary(FILES, ['b']), '1 staged \u00b7 2 unstaged');
});

// ---- commit-message-editor.js ----

test('validateCommitMessage trims but rejects empty, over-long and blank messages', () => {
  assert.deepEqual(validateCommitMessage('  fix parser  '), { valid: true, message: 'fix parser' });
  assert.equal(validateCommitMessage('   ').valid, false);
  assert.equal(validateCommitMessage('\n\t').valid, false);
  assert.equal(validateCommitMessage('x'.repeat(MAX_COMMIT_MESSAGE_LENGTH + 1)).valid, false);
  assert.equal(validateCommitMessage('line one\nline two').message, 'line one line two');
});

test('commitCounter and isOverLimit track message length', () => {
  assert.equal(commitCounter('abc'), '3/' + MAX_COMMIT_MESSAGE_LENGTH);
  assert.equal(isOverLimit('abc'), false);
  assert.equal(isOverLimit('x'.repeat(MAX_COMMIT_MESSAGE_LENGTH + 1)), true);
});

test('commitSummary formats singular and plural file counts', () => {
  assert.equal(commitSummary('msg', 1), 'msg \u00b7 1 file');
  assert.equal(commitSummary('msg', 3), 'msg \u00b7 3 files');
});
