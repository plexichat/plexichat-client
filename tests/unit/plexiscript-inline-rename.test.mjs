import test from 'node:test';
import assert from 'node:assert/strict';

import {
    MAX_NAME_LENGTH,
    validateFileNameInput,
} from '../../src/js/plexiscript/file-name.js';

test('inline rename trims whitespace and accepts a fresh name', () => {
    assert.deepEqual(
        validateFileNameInput('  app.js  ', [{ id: 'f1', name: 'old.js' }], 'f1'),
        { valid: true, name: 'app.js' },
    );
});

test('inline rename rejects empty and whitespace-only names', () => {
    assert.equal(validateFileNameInput('', [], null).valid, false);
    assert.equal(validateFileNameInput('   ', [], null).valid, false);
    assert.match(validateFileNameInput('', [], null).error, /empty/i);
});

test('inline rename rejects path traversal and separators', () => {
    for (const raw of ['../secret.txt', 'folder/app.js', '..\\secret.txt', '~/.env']) {
        const result = validateFileNameInput(raw, [], null);
        assert.equal(result.valid, false, raw);
        assert.match(result.error, /path separator|\.\./i);
    }
});

test('inline rename rejects over-long names', () => {
    const long = 'a'.repeat(MAX_NAME_LENGTH + 1) + '.txt';
    const result = validateFileNameInput(long, [], null);
    assert.equal(result.valid, false);
    assert.match(result.error, /characters or fewer/i);
});

test('inline rename rejects names already used by another file', () => {
    const files = [{ id: 'f1', name: 'app.js' }, { id: 'f2', name: 'util.js' }];
    const duplicate = validateFileNameInput('util.js', files, 'f1');
    assert.equal(duplicate.valid, false);
    assert.match(duplicate.error, /already exists/i);
    // Renaming a file to its own current name is not a duplicate.
    assert.deepEqual(validateFileNameInput('app.js', files, 'f1'), { valid: true, name: 'app.js' });
});

test('inline rename sanitizes reserved characters into a usable name', () => {
    const result = validateFileNameInput('a:b?c.txt', [], null);
    assert.deepEqual(result, { valid: true, name: 'a_b_c.txt' });
});
