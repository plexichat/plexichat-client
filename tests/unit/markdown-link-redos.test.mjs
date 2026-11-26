// Regression: renderMarkdown()'s link matcher used `[^)\s]+` for the URL,
// which also matched `[`. A message of many "[a](" with no closing ")" made
// each candidate `[` scan across every later link start to the end of the
// string, then backtrack one character at a time -- O(n^2) catastrophic
// backtracking that froze the main thread (~5s for a 64k-char message,
// ~80s for 256k). The URL token now refuses to consume `[`, so each attempt
// is bounded by the text before the next link start and the pass is linear.
//
// The second test pins the URL gate so the ReDoS fix cannot be mistaken for
// a weakened href sanitizer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A real origin is required: sanitizeUrl resolves against window.location.origin.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
window.sanitizeUrl = sanitize.sanitizeUrl;
window.sanitizeCssColor = sanitize.sanitizeCssColor;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');

function elapsedMs(fn) {
    const start = process.hrtime.bigint();
    fn();
    return Number(process.hrtime.bigint() - start) / 1e6;
}

test('renderMarkdown stays linear on a storm of unterminated "[a](" link starts (ReDoS)', () => {
    // Warm up the JIT so the first measurement is not the compile pass.
    renderMarkdown('[a]('.repeat(500));

    // The old `[^)\s]+` URL token made these quadratic: 16k -> ~0.12s,
    // 64k -> ~5s, 256k -> ~80s. The fixed parser handles all of them in a
    // few milliseconds, so an absolute bound is a robust, non-vacuous probe.
    for (const n of [4000, 16000, 32000]) {
        const input = '[a]('.repeat(n);
        const ms = elapsedMs(() => renderMarkdown(input));
        assert.ok(
            ms < 2000,
            `renderMarkdown on ${input.length} chars of "[a](" took ${ms.toFixed(0)}ms (expected < 2000ms)`,
        );
    }
});

test('ReDoS fix did not weaken link parsing or the URL scheme gate', () => {
    const link = renderMarkdown('[site](https://example.com/x?a=1&b=2)');
    assert.match(link, /<a href="https:\/\/example\.com\/x\?a=1&amp;b=2"/);
    assert.match(link, />site<\/a>/);

    const js = renderMarkdown('[x](javascript:alert(1))');
    assert.doesNotMatch(js, /<a /, 'javascript: markdown links must stay inert');
    assert.match(js, /javascript:alert\(1\)/, 'unsafe link stays as inert text');
});
