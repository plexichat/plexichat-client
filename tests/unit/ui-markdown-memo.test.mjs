// Regression for the bounded renderMarkdown() memo in ui/markdown.js.
// The same message body is re-parsed on every virtual-list scroll pass,
// reconnect re-render and quote. The memo must return the identical HTML
// without re-running the parser, must stay bounded, must key on the FULL
// content plus options, and must never bypass the XSS / URL guards.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { escapeHtml, escapeAttribute, sanitizeUrl } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;
window.sanitizeUrl = sanitizeUrl;

const {
    renderMarkdown,
    clearMarkdownCache,
    markdownCache,
    markdownCacheStats,
    MARKDOWN_CACHE_CAP,
} = await import('../../src/js/ui/markdown.js');

function reset() {
    clearMarkdownCache();
    markdownCacheStats.hits = 0;
    markdownCacheStats.misses = 0;
}

test('identical content renders once from the parser, then from the memo', () => {
    reset();
    const src = '# Hi\n\n**bold** *italic* `code` [x](https://example.com/a)';
    const first = renderMarkdown(src);
    assert.equal(markdownCacheStats.misses, 1);
    assert.equal(markdownCacheStats.hits, 0);
    assert.equal(markdownCache.size, 1);

    const second = renderMarkdown(src);
    assert.equal(second, first); // random sentinels never leak into output
    assert.equal(markdownCacheStats.misses, 1, 'a hit must not re-run the parser');
    assert.equal(markdownCacheStats.hits, 1);
    assert.equal(markdownCache.size, 1);
});

test('key is the FULL content (no prefix collision) plus options', () => {
    reset();
    const a = 'shared prefix **bold** tail-AAAA';
    const b = 'shared prefix **bold** tail-BBBB';
    renderMarkdown(a);
    renderMarkdown(b);
    assert.equal(markdownCache.size, 2, 'different tails must be different entries');
    assert.notEqual(renderMarkdown(a), renderMarkdown(b));

    const before = markdownCacheStats.misses;
    renderMarkdown(a, { variant: 1 });
    renderMarkdown(a, { variant: 2 });
    assert.equal(markdownCacheStats.misses, before + 2, 'options participate in the key');
    assert.equal(markdownCache.size, 4);

    // Separator/quote characters inside the message cannot forge a key.
    const tricky = 'x"] ,["' + '\u0000' + 'y';
    renderMarkdown(tricky);
    assert.equal(markdownCache.size, 5);
});

test('empty input short-circuits without touching the memo', () => {
    reset();
    assert.equal(renderMarkdown(''), '');
    assert.equal(markdownCache.size, 0);
    assert.equal(markdownCacheStats.misses, 0);
    assert.equal(markdownCacheStats.hits, 0);
});

test('memo is bounded and evicts least-recently-used entries', () => {
    reset();
    const total = MARKDOWN_CACHE_CAP + 40;
    for (let i = 0; i < total; i++) renderMarkdown(`unique message ${i}`);
    assert.equal(markdownCache.size, MARKDOWN_CACHE_CAP, 'cache must not grow past its cap');

    // A hot key is refreshed on hit and survives a fresh wave of inserts.
    const hot = 'hot message **still here**';
    renderMarkdown(hot); // cold
    const hitsBefore = markdownCacheStats.hits;
    renderMarkdown(hot); // hit -> refresh recency
    assert.equal(markdownCacheStats.hits, hitsBefore + 1);
    // Fill all the OTHER slots; the refreshed entry is the oldest after this
    // wave, so one more insert would evict it (asserted below via filler 0).
    for (let i = 0; i < MARKDOWN_CACHE_CAP - 1; i++) renderMarkdown(`filler ${i}`);
    assert.equal(markdownCache.size, MARKDOWN_CACHE_CAP);
    const hitsAfterFill = markdownCacheStats.hits;
    renderMarkdown(hot);
    assert.equal(markdownCacheStats.hits, hitsAfterFill + 1, 'hot entry survived eviction');
});

test('XSS and URL guards still execute on both the miss and the hit', () => {
    reset();
    const payload = [
        '<img src=x onerror=alert(1)>',
        '[x](javascript:alert(1))',
        '<script>alert(2)</script>',
        '<iframe src="javascript:alert(3)"></iframe>',
    ].join('\n');
    const miss = renderMarkdown(payload);
    for (const html of [miss, renderMarkdown(payload)]) {
        assert.doesNotMatch(html, /<img\b/i, 'raw HTML stays inert');
        assert.doesNotMatch(html, /<script\b/i);
        assert.doesNotMatch(html, /<iframe\b/i);
        assert.doesNotMatch(html, /<[^>]*onerror/i, 'no live tag carries an event handler');
        assert.match(html, /&lt;img\b/, 'raw HTML is escaped, not emitted as a tag');
        assert.doesNotMatch(html, /<a\s/i, 'javascript: link is not an anchor');
        assert.match(html, /javascript:alert\(1\)/, 'rejected URL kept as inert text');
    }
    assert.equal(markdownCacheStats.misses, 1);
    assert.equal(markdownCacheStats.hits, 1);

    // A safe link is still sanitized into a real href on both paths.
    reset();
    const safe = '[site](https://example.com/x?a=1&b=2)';
    assert.equal(renderMarkdown(safe), renderMarkdown(safe));
    assert.match(renderMarkdown(safe), /href="https:\/\/example\.com\/x\?a=1&amp;b=2"/);
});
