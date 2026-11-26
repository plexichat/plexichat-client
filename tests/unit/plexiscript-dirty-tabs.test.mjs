import test from 'node:test';
import assert from 'node:assert/strict';

import {
    setFileDirty,
    clearAllDirty,
    hasDirtyFiles,
    dirtyMarker,
} from '../../src/js/plexiscript/tabs.js';

const files = [
    { id: 'f1', name: 'app.js', content: 'a' },
    { id: 'f2', name: 'util.js', content: 'b' },
];

test('setFileDirty marks only the target file and does not mutate', () => {
    const out = setFileDirty(files, 'f2', true);
    assert.equal(out[0].dirty, undefined);
    assert.equal(out[1].dirty, true);
    assert.equal(files[1].dirty, undefined);
});

test('setFileDirty can clean one file and ignores unknown ids', () => {
    const dirty = setFileDirty(files, 'f1', true);
    assert.equal(hasDirtyFiles(dirty), true);
    assert.equal(hasDirtyFiles(setFileDirty(dirty, 'f1', false)), false);
    assert.deepEqual(setFileDirty(files, 'missing', true), files);
});

test('clearAllDirty resets every flag', () => {
    const dirty = setFileDirty(setFileDirty(files, 'f1', true), 'f2', true);
    const clean = clearAllDirty(dirty);
    assert.equal(hasDirtyFiles(clean), false);
    assert.deepEqual(clean.map((f) => f.name), ['app.js', 'util.js']);
});

test('dirtyMarker renders only for unsaved files', () => {
    assert.equal(dirtyMarker({ dirty: true }), '\u25cf');
    assert.equal(dirtyMarker({ dirty: false }), '');
    assert.equal(dirtyMarker(null), '');
});
