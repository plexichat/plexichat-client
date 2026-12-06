import test from 'node:test';
import assert from 'node:assert/strict';
import {
    dateTextSerial,
    DATE_TEXT_SHAPES,
    DATE_TEXT_SHAPE_BUILDS,
} from '../../src/js/suite/apps/plexisum/formula-engine/functions/date.js';

test('date-text shape table is compiled once, never per DATEVALUE cell', () => {
    assert.equal(DATE_TEXT_SHAPE_BUILDS.count, 1);
    assert.equal(Array.isArray(DATE_TEXT_SHAPES), true);
    assert.equal(DATE_TEXT_SHAPES.length, 9);
    for (const entry of DATE_TEXT_SHAPES) {
        assert.equal(entry[0] instanceof RegExp, true);
        assert.equal(typeof entry[1], 'function');
    }
    const before = DATE_TEXT_SHAPE_BUILDS.count;
    for (let i = 0; i < 2000; i += 1) {
        dateTextSerial('2024-01-02T03:04:05');
        dateTextSerial('01/02/2024');
        dateTextSerial('02-Jan-24');
        dateTextSerial('not a date');
    }
    assert.equal(DATE_TEXT_SHAPE_BUILDS.count, before);
    assert.equal(DATE_TEXT_SHAPE_BUILDS.count, 1);
});

test('hoisted shapes keep all nine spellings and the rejection rules', () => {
    const cases = [
        ['2024-01-02T03:04:05', 45293],
        ['2024-01-02', 45293],
        ['2024/01/02', 45293],
        ['01/02/2024', 45293],
        ['01-02-2024', 45293],
        ['02-Jan-2024', 45293],
        ['January 2, 2024', 45293],
        ['01/02/24', 45293],
        ['02-Jan-24', 45293],
        ['2023-02-29', null],
        ['not a date', null],
        ['', null],
    ];
    for (const [text, expected] of cases) {
        assert.equal(dateTextSerial(text), expected, text);
    }
});
