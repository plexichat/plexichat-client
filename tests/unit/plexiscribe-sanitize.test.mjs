import test from 'node:test';
import assert from 'node:assert/strict';

import {
    sanitizeBlocks,
    sanitizeMarks,
    sanitizeStyles,
    serializeToContentXml,
} from '../../src/js/plexiscribe/document.js';

test('sanitizeStyles keeps only known safe keys', () => {
    const out = sanitizeStyles({
        fontFamily: 'Inter',
        fontSize: 12,
        color: 'red',
        __proto__: 'x',
        backgroundImage: 'url(javascript:alert(1))',
        onerror: 'alert(1)',
    });
    assert.equal(out.fontFamily, 'Inter');
    assert.equal(out.fontSize, '12');
    assert.equal(out.color, 'red');
    assert.equal(out.backgroundImage, undefined);
    assert.equal(out.onerror, undefined);
});

test('sanitizeStyles strips dangerous CSS values', () => {
    const out = sanitizeStyles({
        color: 'red; background-image:url(javascript:alert(1))',
        fontFamily: 'expression(alert(1))',
    });
    // A value sanitized to empty drops the key entirely.
    assert.equal(out.color, undefined);
    assert.equal(out.fontFamily, undefined);
});

test('sanitizeMarks drops unknown keys and non-numeric ranges', () => {
    const out = sanitizeMarks([
        { start: 0, end: 4, key: 'bold', value: true },
        { start: 0, end: 4, key: 'onerror', value: 'alert(1)' },
        { start: 'NaN', end: 'x', key: 'bold', value: true },
        { start: -1, end: 2, key: 'bold', value: true },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].key, 'bold');
});

test('sanitizeMarks neutralizes javascript: links', () => {
    const out = sanitizeMarks([
        { start: 0, end: 4, key: 'link', value: 'javascript:alert(1)' },
        { start: 0, end: 4, key: 'link', value: 'https://example.com' },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].value, 'https://example.com');
});

test('sanitizeBlocks coerces malformed blocks', () => {
    const out = sanitizeBlocks([
        { id: 'b1', type: 'paragraph', content: 'hi', styles: { color: 'red' }, marks: [] },
        null,
        { type: 'paragraph', content: 42, styles: { onerror: 'x' } },
    ]);
    assert.equal(out.length, 3);
    assert.equal(out[0].id, 'b1');
    assert.equal(out[0].content, 'hi');
    assert.equal(out[1].type, 'paragraph');
    assert.equal(out[1].content, '');
    assert.equal(out[2].content, '');
    assert.deepEqual(out[2].styles, {});
});

test('sanitizeBlocks preserves durable image and table fields', () => {
    const out = sanitizeBlocks([
        { id: 'i1', type: 'image', src: 'https://x/y.png', caption: 'cap', alt: 'a' },
        { id: 'i2', type: 'image', src: 'javascript:alert(1)', caption: 'evil' },
        { id: 't1', type: 'table', rows: [['a', 'b'], ['c', 'd']] },
    ]);
    assert.equal(out[0].src, 'https://x/y.png');
    assert.equal(out[0].caption, 'cap');
    // javascript: image src is neutralized.
    assert.equal(out[1].src, '');
    assert.deepEqual(out[2].rows, [['a', 'b'], ['c', 'd']]);
});

test('serializeToContentXml persists image src and table rows', () => {
    const xml = serializeToContentXml({
        blocks: [
            { id: 'i1', type: 'image', src: 'https://x/y.png', caption: 'cap' },
            { id: 't1', type: 'table', rows: [['a', 'b']] },
            { id: 'p1', type: 'paragraph', content: 'hi' },
        ],
    });
    assert.ok(xml.includes('src="https://x/y.png"'));
    assert.ok(xml.includes('caption="cap"'));
    // The rows JSON is attribute-escaped (quotes become &quot;).
    assert.ok(xml.includes('rows="[[&quot;a&quot;,&quot;b&quot;]]"'));
    assert.ok(xml.includes('>hi</p>'));
});
