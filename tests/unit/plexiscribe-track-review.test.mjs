import test from 'node:test';
import assert from 'node:assert/strict';

const track = await import('../../src/js/plexiscribe/track.js');

const HTML = '<p>Hello <ins data-tc-author="Ann">brave</ins> <del data-tc-author="Bob">old</del> world <ins data-tc-author="Ann">again</ins></p>';

test('listChanges reports markers in document order with authors', () => {
    const changes = track.listChanges(HTML);
    assert.equal(changes.length, 3);
    assert.deepEqual(changes.map((c) => c.type), ['insert', 'delete', 'insert']);
    assert.deepEqual(changes.map((c) => c.text), ['brave', 'old', 'again']);
    assert.deepEqual(changes.map((c) => c.author), ['Ann', 'Bob', 'Ann']);
});

test('acceptChange keeps insertions and drops deletions', () => {
    assert.equal(track.resolveChangeAt(HTML, 0, true), '<p>Hello brave <del data-tc-author="Bob">old</del> world <ins data-tc-author="Ann">again</ins></p>');
    assert.equal(track.resolveChangeAt(HTML, 1, true), '<p>Hello <ins data-tc-author="Ann">brave</ins>  world <ins data-tc-author="Ann">again</ins></p>');
});

test('rejectChange drops insertions and restores deletions', () => {
    assert.equal(track.resolveChangeAt(HTML, 0, false), '<p>Hello  <del data-tc-author="Bob">old</del> world <ins data-tc-author="Ann">again</ins></p>');
    assert.equal(track.resolveChangeAt(HTML, 1, false), '<p>Hello <ins data-tc-author="Ann">brave</ins> old world <ins data-tc-author="Ann">again</ins></p>');
});

test('resolving one change leaves the others intact', () => {
    const result = track.resolveChangeAt(HTML, 2, true);
    assert.equal(track.listChanges(result).length, 2);
    assert.ok(result.includes('again'));
    assert.ok(result.includes('brave'));
    assert.ok(result.includes('<del'));
});

test('accept all / reject all still work on whole documents', () => {
    assert.equal(track.acceptAll(HTML), '<p>Hello brave  world again</p>');
    assert.equal(track.rejectAll(HTML), '<p>Hello  old world </p>');
});
