// Regression: renderMarkdown used to guard on the statically imported
// `sanitizeUrl` binding but call the unrelated `window.sanitizeUrl` bridge:
//
//     typeof sanitizeUrl === "function" ? window.sanitizeUrl(url) : url
//
// The import is always a function, so the guard always passed and the call
// always went to the window global.  Any context where the bridge had not been
// installed (here: it is deliberately never assigned) therefore threw a
// TypeError while rendering a markdown link instead of returning the
// sanitized href.  The renderer now calls the imported implementation
// directly, so link safety no longer depends on the window bridge.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A real origin is required: sanitizeUrl resolves against window.location.origin.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
// Intentionally do NOT install the `window.sanitizeUrl` bridge.

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');

test('links are sanitized with no window.sanitizeUrl bridge installed', () => {
    assert.equal(typeof window.sanitizeUrl, 'undefined');

    const html = renderMarkdown('[site](https://example.com/x)');
    assert.match(html, /<a href="https:\/\/example\.com\/x"/);
    assert.match(html, />site<\/a>/);
});

test('javascript: links stay inert with no window.sanitizeUrl bridge installed', () => {
    assert.equal(typeof window.sanitizeUrl, 'undefined');

    const html = renderMarkdown('[x](javascript:alert(1))');
    assert.doesNotMatch(html, /<a /);
    assert.match(html, /javascript:alert\(1\)/);
});
