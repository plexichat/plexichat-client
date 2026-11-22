import test from 'node:test';
import assert from 'node:assert/strict';
import { secondaryFileFor, swapActiveId, splitClass, canSplit } from '../../src/js/plexiscript/split.js';

const files = [
    { id: 'f1', name: 'a.js', content: 'a' },
    { id: 'f2', name: 'b.js', content: 'b' },
    { id: 'f3', name: 'c.js', content: 'c' },
];

test('secondaryFileFor picks a different file than the active one', () => {
    assert.deepEqual(secondaryFileFor(files, 'f1'), files[1]);
    assert.deepEqual(secondaryFileFor(files, 'f2'), files[0]);
});

test('secondaryFileFor returns null with a single or empty project', () => {
    assert.equal(secondaryFileFor([files[0]], 'f1'), null);
    assert.equal(secondaryFileFor([], null), null);
});

test('swapActiveId makes the secondary file primary', () => {
    assert.equal(swapActiveId('f1', 'f2'), 'f2');
    assert.equal(swapActiveId('f1', null), 'f1');
});

test('splitClass and canSplit describe layout availability', () => {
    assert.equal(splitClass(true), 'plexiscript-split');
    assert.equal(splitClass(false), '');
    assert.equal(canSplit(files), true);
    assert.equal(canSplit([files[0]]), false);
});
