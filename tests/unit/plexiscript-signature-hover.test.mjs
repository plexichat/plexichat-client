import test from 'node:test';
import assert from 'node:assert/strict';
import { wordAt, hoverDocs, signatureHelp } from '../../src/js/plexiscript/docs.js';

test('wordAt extracts the identifier around an offset', () => {
    const text = 'const result = xs.map(fn);';
    assert.deepEqual(wordAt(text, text.indexOf('map') + 1), { word: 'map', start: text.indexOf('map'), end: text.indexOf('map') + 3 });
});
test('wordAt returns null for punctuation/out of range', () => {
    assert.equal(wordAt('a + b', 2), null);
    assert.equal(wordAt('abc', 99), null);
});
test('hoverDocs returns known docs and ignores unknown symbols', () => {
    assert.match(hoverDocs('javascript', 'map').doc, /new array/);
    assert.equal(hoverDocs('javascript', 'nope'), null);
    assert.equal(hoverDocs('json', 'console'), null);
});
test('signatureHelp parses parameters', () => {
    const help = signatureHelp('javascript', 'map');
    assert.match(help.label, /array\.map/);
    assert.ok(help.parameters.length >= 1);
    assert.ok(help.example.includes('map'));
});
