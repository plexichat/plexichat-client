import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    MATCH_CLASS,
    highlightText,
    setHighlightedText,
    splitHighlight,
} = await import('../../src/js/suite/launcher/highlight.js');

test('splitHighlight is case-insensitive and keeps original text', () => {
    const parts = splitHighlight('Alpha alpha ALPHA', 'alpha');
    assert.equal(parts.filter((p) => p.match).length, 3);
    assert.equal(parts.map((p) => p.text).join(''), 'Alpha alpha ALPHA');
    assert.deepEqual(splitHighlight('hello', ''), [{ text: 'hello', match: false }]);
});

test('regex-special queries are treated literally', () => {
    const parts = splitHighlight('a.b aXb', 'a.b');
    assert.equal(parts.filter((p) => p.match).length, 1);
    assert.equal(parts.find((p) => p.match).text, 'a.b');
});

test('highlightText wraps matches in mark elements only when needed', () => {
    assert.equal(highlightText('hello', 'zzz'), null);
    const frag = highlightText('Meeting notes', 'meet');
    assert.ok(frag);
    const marks = [...frag.querySelectorAll('mark')];
    assert.equal(marks.length, 1);
    assert.equal(marks[0].textContent, 'Meet');
    assert.equal(marks[0].className, MATCH_CLASS);
    assert.equal(frag.textContent, 'Meeting notes');
});

test('setHighlightedText never parses query or item text as HTML', () => {
    const el = window.document.createElement('strong');
    const evil = '<img src=x onerror=alert(1)>';
    setHighlightedText(el, evil, 'img');
    assert.equal(el.querySelector('img'), null, 'no live elements created');
    assert.equal(el.querySelector('mark').textContent, 'img');
    assert.ok(el.textContent.includes('onerror=alert(1)'));

    setHighlightedText(el, 'plain', '');
    assert.equal(el.textContent, 'plain');
    assert.equal(el.querySelector('mark'), null);
});
