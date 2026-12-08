// Scalar perf regression for the renderMarkdown() cache-key memo in
// ui/markdown.js. Every cache hit used to rebuild the composite key with
// JSON.stringify over the full message and then hash that fresh string again.
// The key memo is keyed by the source string itself, whose hash the engine
// caches on the string object, so repeat renders are O(1). No DOM, no deep
// diffs -- scalar assertions only.

import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { location: { origin: 'https://plexichat.example' } };

const {
    renderMarkdown,
    clearMarkdownCache,
    markdownCache,
    markdownCacheStats,
    markdownKeyMemo,
    markdownKeyMemoStats,
    MARKDOWN_KEY_MEMO_CAP,
} = await import('../../src/js/ui/markdown.js');

function reset() {
    clearMarkdownCache();
    markdownKeyMemo.clear();
    markdownKeyMemoStats.builds = 0;
    markdownKeyMemoStats.hits = 0;
    markdownCacheStats.hits = 0;
    markdownCacheStats.misses = 0;
}

test('repeat renders of one message build its key once', () => {
    reset();
    const src = Array.from({ length: 40 }, (_, i) => `line ${i} **bold** and plain words`).join('\n');
    const first = renderMarkdown(src);
    for (let i = 0; i < 49; i += 1) assert.equal(renderMarkdown(src), first);
    assert.equal(markdownKeyMemoStats.builds, 1, 'the key is built once, not on every hit');
    assert.equal(markdownKeyMemoStats.hits, 49);
    assert.equal(markdownCacheStats.misses, 1);
    assert.equal(markdownCacheStats.hits, 49);
});

test('distinct messages each build their key once', () => {
    reset();
    for (let i = 0; i < 100; i += 1) renderMarkdown(`unique message ${i}`);
    for (let i = 0; i < 100; i += 1) renderMarkdown(`unique message ${i}`);
    assert.equal(markdownKeyMemoStats.builds, 100);
    assert.equal(markdownKeyMemoStats.hits, 100);
    assert.equal(markdownCacheStats.misses, 100);
    assert.equal(markdownCacheStats.hits, 100);
});

test('an equal string with a different identity still hits the memo', () => {
    reset();
    renderMarkdown('same content');
    // join() forces a fresh string object rather than the same literal.
    renderMarkdown(['same', 'content'].join(' '));
    assert.equal(markdownKeyMemoStats.builds, 1);
    assert.equal(markdownKeyMemoStats.hits, 1);
});

test('key memo is bounded', () => {
    reset();
    for (let i = 0; i < MARKDOWN_KEY_MEMO_CAP + 40; i += 1) renderMarkdown(`bounded message ${i}`);
    assert.equal(markdownKeyMemo.size, MARKDOWN_KEY_MEMO_CAP);
});

test('a changed origin invalidates the key memo', () => {
    reset();
    const src = 'origin sensitive [x](https://example.com/y)';
    renderMarkdown(src);
    assert.equal(markdownKeyMemoStats.builds, 1);
    globalThis.window.location.origin = 'https://other.example';
    try {
        renderMarkdown(src);
    } finally {
        globalThis.window.location.origin = 'https://plexichat.example';
    }
    assert.equal(markdownKeyMemoStats.builds, 2, 'a key from another origin is never reused');
    assert.equal(markdownCache.size, 2, 'each origin keeps its own render');
});

test('options renders bypass the key memo', () => {
    reset();
    const opts = { variant: 1 };
    renderMarkdown('flagged', opts);
    renderMarkdown('flagged', opts);
    assert.equal(markdownKeyMemo.size, 0);
    assert.equal(markdownKeyMemoStats.builds, 0);
    // The render cache itself still hits: the JSON key is content-equal.
    assert.equal(markdownCacheStats.misses, 1);
    assert.equal(markdownCacheStats.hits, 1);
});
