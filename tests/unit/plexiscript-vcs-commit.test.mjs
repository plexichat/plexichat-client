import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COMMIT_MESSAGE_LENGTH, validateCommitMessage, commitSummary } from '../../src/js/plexiscript/commit-message.js';
test('validateCommitMessage trims and accepts a message', () => {
    assert.deepEqual(validateCommitMessage('  fix parser  '), { valid: true, message: 'fix parser' });
});
test('validateCommitMessage rejects empty and over-long messages', () => {
    assert.equal(validateCommitMessage('   ').valid, false);
    assert.equal(validateCommitMessage('a'.repeat(MAX_COMMIT_MESSAGE_LENGTH + 1)).valid, false);
});
test('validateCommitMessage collapses line breaks', () => {
    assert.deepEqual(validateCommitMessage('fix\nparser'), { valid: true, message: 'fix parser' });
});
test('commitSummary describes files', () => {
    assert.equal(commitSummary('fix', 1), 'fix \u00b7 1 file');
    assert.equal(commitSummary('fix', 3), 'fix \u00b7 3 files');
});
