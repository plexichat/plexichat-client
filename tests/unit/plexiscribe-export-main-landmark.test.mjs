// Regression: exportToHtml() writes a standalone .html document that is
// downloaded and opened directly by the user. With no app shell present the
// document must expose its own <main> landmark so screen-reader users have a
// primary content region. Assertions are scalar/attribute-only: no DOM is
// constructed and no deep-diff is performed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { exportToHtml } = await import('../../src/js/plexiscribe/export.js');

const DOC = {
    blocks: [
        { type: 'heading1', content: 'Title' },
        { type: 'paragraph', content: 'Body text' },
    ],
};

test('exportToHtml standalone document opens <body> with a main landmark', () => {
    const html = exportToHtml(DOC);
    assert.match(html, /<\/head><body><main>/,
        'the exported document body must open with a <main> landmark');
});

test('exportToHtml wraps all exported content in the main landmark', () => {
    const html = exportToHtml(DOC);
    assert.match(html, /<\/main><\/body><\/html>/,
        'the main landmark must close at the end of the exported document body');
});

test('exportToHtml exposes exactly one main landmark', () => {
    const html = exportToHtml(DOC);
    const opens = html.match(/<main(?:\s|>)/g) || [];
    const closes = html.match(/<\/main\s*>/g) || [];
    assert.equal(opens.length, 1, 'exactly one opening main tag');
    assert.equal(closes.length, 1, 'exactly one closing main tag');
});

test('exportToHtml source writes the main landmark around serialized blocks', () => {
    const source = readFileSync(new URL('../../src/js/plexiscribe/export.js', import.meta.url), 'utf8');
    assert.match(source, /<body><main>/, 'source opens main together with body');
    assert.match(source, /<\/main><\/body><\/html>/, 'source closes main before body/html');
});
