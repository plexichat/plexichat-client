// Regression: renderMarkdown() matched list markers with /^\s*[-*+]\s+/ and
// threw the leading whitespace away, so every item of a nested list was
// emitted as a sibling in one flat <ul>/<ol>. A nested item must open a child
// list inside the previous item (and a dedent must close back out), otherwise
// the rendered indentation/hierarchy is lost.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A real origin is required: sanitizeUrl resolves against window.location.origin.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { escapeHtml, escapeAttribute, sanitizeUrl } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
window.sanitizeUrl = sanitizeUrl;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');

const count = (html, needle) => html.split(needle).length - 1;

test('a nested unordered list keeps one <ul> per indentation level', () => {
    const html = renderMarkdown('- a\n  - b\n    - c\n- d');
    assert.equal(count(html, '<ul>'), 3, html);
    assert.equal(count(html, '</ul>'), 3, html);
    assert.equal(count(html, '<li>'), 4, html);
    assert.match(html, /<li>a<ul><li>b<ul><li>c<\/li><\/ul><\/li><\/ul><\/li>/);
    assert.match(html, /<\/ul><\/li><li>d<\/li><\/ul>/);
});

test('an ordered list nested in an unordered item keeps its marker type', () => {
    const html = renderMarkdown('- a\n  1. b\n  2. c\n- d');
    assert.match(html, /<li>a<ol><li>b<\/li><li>c<\/li><\/ol><\/li>/);
    assert.equal(count(html, '<ul>'), 1, html);
    assert.equal(count(html, '<ol>'), 1, html);
});

test('a dedent closes the nested list and returns to the outer one', () => {
    const html = renderMarkdown('1. one\n   - sub\n2. two');
    assert.match(html, /<ol><li>one<ul><li>sub<\/li><\/ul><\/li><li>two<\/li><\/ol>/);
    assert.equal(count(html, '<ol>'), 1, html);
    assert.equal(count(html, '<ul>'), 1, html);
});

test('a flat list is still a single list', () => {
    const html = renderMarkdown('- one\n- two');
    assert.equal(html, '<ul><li>one</li><li>two</li></ul>');
});
