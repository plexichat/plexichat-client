// Scalar regression for the PlexiStash upload content-type mapping hoist.
// guessContentType() used to rebuild its extension RegExp and MIME map for
// every file in an upload batch. No DOM, no deep-diff: counters + strings.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    guessContentType,
    getContentTypeMap,
    clearContentTypeMap,
    contentTypeMapStats,
} from '../../src/js/suite/apps/plexistash/upload.js';

test('one MIME map build serves a batch of uploads', () => {
    clearContentTypeMap();
    assert.equal(contentTypeMapStats.builds, 0);
    for (let i = 0; i < 200; i += 1) {
        assert.equal(guessContentType('file' + i + '.txt'), 'text/plain');
    }
    assert.equal(contentTypeMapStats.builds, 1, '200 files share one hoisted map');
    const first = getContentTypeMap();
    const second = getContentTypeMap();
    assert.equal(first, second, 'table is shared, not rebuilt');
    assert.equal(first.txt, 'text/plain');
    assert.equal(first.pdf, 'application/pdf');
    assert.equal(Object.isFrozen(first), true, 'shared table is read-only');
});

test('hoisted build is byte-identical to the inline mapping', () => {
    const cases = [
        ['notes.txt', 'text/plain'],
        ['README.MD', 'text/markdown'],
        ['data.csv', 'text/csv'],
        ['config.json', 'application/json'],
        ['paper.pdf', 'application/pdf'],
        ['pic.PNG', 'image/png'],
        ['pic.jpg', 'image/jpeg'],
        ['pic.JPEG', 'image/jpeg'],
        ['pic.gif', 'image/gif'],
        ['pic.webp', 'image/webp'],
        ['pic.svg', 'image/svg+xml'],
        ['song.mp3', 'audio/mpeg'],
        ['song.wav', 'audio/wav'],
        ['song.ogg', 'audio/ogg'],
        ['clip.mp4', 'video/mp4'],
        ['clip.webm', 'video/webm'],
        ['clip.mov', 'video/quicktime'],
        ['bundle.zip', 'application/zip'],
        ['mystery.xyz', ''],
        ['noextension', ''],
        ['', ''],
        [null, ''],
        [undefined, ''],
    ];
    for (const [name, expected] of cases) {
        assert.equal(guessContentType(name), expected, 'content type for ' + String(name));
    }
});

test('reset rebuilds once and keeps values identical', () => {
    clearContentTypeMap();
    assert.equal(guessContentType('a.pdf'), 'application/pdf');
    assert.equal(contentTypeMapStats.builds, 1);
    assert.equal(guessContentType('b.txt'), 'text/plain');
    assert.equal(contentTypeMapStats.builds, 1);
    clearContentTypeMap();
    assert.equal(contentTypeMapStats.builds, 0);
    assert.equal(guessContentType('c.zip'), 'application/zip');
    assert.equal(contentTypeMapStats.builds, 1);
});
