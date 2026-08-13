import test from 'node:test';
import assert from 'node:assert/strict';

import {
    cellAddress,
    cellKey,
    columnLabel,
    decodeCellKey,
    parseEntry,
    rawCellText,
} from '../../src/js/suite/apps/plexisum/local-viewer.js';

test('parseEntry classifies input like the server workspace editor', () => {
    assert.deepEqual(parseEntry(''), { clear: true });
    assert.deepEqual(parseEntry('   '), { value_type: 'text', value: '   ' });
    assert.deepEqual(parseEntry('=A1*4'), { value_type: 'formula', value: 'A1*4' });
    assert.deepEqual(parseEntry('TRUE'), { value_type: 'boolean', value: true });
    assert.deepEqual(parseEntry('FALSE'), { value_type: 'boolean', value: false });
    assert.deepEqual(parseEntry('42'), { value_type: 'number', value: 42 });
    assert.deepEqual(parseEntry('-3.5'), { value_type: 'number', value: -3.5 });
    assert.deepEqual(parseEntry('hello'), { value_type: 'text', value: 'hello' });
});

test('parseEntry does not treat a lone equals sign as a formula', () => {
    assert.deepEqual(parseEntry('='), { value_type: 'text', value: '=' });
});

test('rawCellText renders the formula-bar representation', () => {
    assert.equal(rawCellText(null), '');
    assert.equal(rawCellText({ value_type: 'formula', formula: 'A1*2' }), '=A1*2');
    assert.equal(rawCellText({ value_type: 'boolean', value: true }), 'TRUE');
    assert.equal(rawCellText({ value_type: 'number', value: 7 }), '7');
    assert.equal(rawCellText({ value_type: 'text', value: 'x' }), 'x');
});

test('columnLabel converts index to A1 letters', () => {
    assert.equal(columnLabel(0), 'A');
    assert.equal(columnLabel(25), 'Z');
    assert.equal(columnLabel(26), 'AA');
    assert.equal(columnLabel(27), 'AB');
    assert.equal(columnLabel(701), 'ZZ');
});

test('cellAddress formats row/column as A1', () => {
    assert.equal(cellAddress(0, 0), 'A1');
    assert.equal(cellAddress(9, 2), 'C10');
});

test('cellKey and decodeCellKey round-trip packed coordinates', () => {
    const key = cellKey(12, 34);
    assert.deepEqual(decodeCellKey(key), { row: 12, col: 34 });
    assert.equal(cellKey(0, 0), 0);
    assert.equal(cellKey(1, 0), 16384);
});
