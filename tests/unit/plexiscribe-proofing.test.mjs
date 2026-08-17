import test from 'node:test';
import assert from 'node:assert/strict';

const {
    clampMargin,
    countDocument,
    estimatePages,
    resolvePageDimensions,
} = await import('../../src/js/plexiscribe/proofing.js');

test('countDocument counts words, characters, lines, and paragraphs', () => {
    const counts = countDocument('Hello world\n\nSecond paragraph here.');
    assert.equal(counts.words, 5);
    assert.equal(counts.characters, 'Hello world\n\nSecond paragraph here.'.length);
    assert.equal(counts.charactersNoSpaces, 30);
    assert.equal(counts.lines, 3);
    assert.equal(counts.paragraphs, 2);
});

test('countDocument handles empty and whitespace-only text', () => {
    assert.deepEqual(countDocument(''), {
        words: 0,
        characters: 0,
        charactersNoSpaces: 0,
        lines: 0,
        paragraphs: 0,
    });
    assert.equal(countDocument('   \n  ').words, 0);
    assert.equal(countDocument(null).words, 0);
});

test('estimatePages rounds up and floors at 1', () => {
    assert.equal(estimatePages(0), 1);
    assert.equal(estimatePages(1), 1);
    assert.equal(estimatePages(500), 1);
    assert.equal(estimatePages(501), 2);
    assert.equal(estimatePages(1000, 250), 4);
    assert.equal(estimatePages(100, 0), 1, 'invalid density falls back to default');
});

test('resolvePageDimensions swaps axes for landscape', () => {
    const portrait = resolvePageDimensions('A4', 'portrait');
    assert.equal(portrait.width, 210);
    assert.equal(portrait.height, 297);
    assert.equal(portrait.orientation, 'portrait');

    const landscape = resolvePageDimensions('A4', 'landscape');
    assert.equal(landscape.width, 297);
    assert.equal(landscape.height, 210);
    assert.equal(landscape.orientation, 'landscape');
});

test('resolvePageDimensions falls back to A4 on unknown size', () => {
    const dims = resolvePageDimensions('Bogus', 'portrait');
    assert.equal(dims.id, 'A4');
    assert.equal(dims.width, 210);
    assert.equal(dims.height, 297);
});

test('clampMargin bounds and defaults margins to a printable range', () => {
    assert.equal(clampMargin(20), 20);
    assert.equal(clampMargin('20'), 20);
    assert.equal(clampMargin(-5), 0);
    assert.equal(clampMargin(1000), 100);
    assert.equal(clampMargin('abc'), 20);
    assert.equal(clampMargin(25.6), 26, 'rounds to nearest mm');
});
