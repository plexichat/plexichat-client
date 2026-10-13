// Regression: the ordered-list matcher treated ANY character after the digits
// as the list marker (`/^\s*\d+.\s+/`, an unescaped dot), so a plain paragraph
// that merely started with a multi-digit number was re-rendered as an ordered
// list with the number eaten: "2024 was a year" became `<ol><li>was a year`
// and "100 messages arrived" lost its "100". CommonMark (and the reader)
// requires a literal "." after the number, so the marker must be escaped.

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

test('a paragraph starting with a number is not turned into an ordered list', () => {
    for (const line of ['2024 was a year', '100 messages arrived', '2x speed is fine']) {
        const html = renderMarkdown(line);
        assert.doesNotMatch(html, /<ol>/, `"${line}" must not become an ordered list`);
        assert.match(html, /<p>/, `"${line}" must stay a paragraph`);
        assert.ok(html.includes(line), `"${line}" must survive intact`);
    }
});

test('a real ordered list still renders as <ol> with every item', () => {
    const html = renderMarkdown('1. first\n2. second');
    assert.match(html, /<ol>/);
    assert.match(html, /<li>first<\/li>/);
    assert.match(html, /<li>second<\/li>/);
});

test('unordered lists still render as <ul>', () => {
    const html = renderMarkdown('- one\n- two');
    assert.match(html, /<ul>/);
    assert.match(html, /<li>one<\/li>/);
    assert.match(html, /<li>two<\/li>/);
});

test('links are rendered with a sanitized href', () => {
    const html = renderMarkdown('[site](https://example.com/x)');
    assert.match(html, /<a href="https:\/\/example\.com\/x"/);
    assert.match(html, />site<\/a>/);
});

test('a javascript: link is left as inert text, not an anchor', () => {
    const html = renderMarkdown('[x](javascript:alert(1))');
    assert.doesNotMatch(html, /<a /);
    assert.match(html, /javascript:alert\(1\)/);
});
