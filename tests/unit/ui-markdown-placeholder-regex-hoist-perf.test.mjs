// Scalar perf regression for the renderMarkdown() placeholder-restoration
// regex hoist in ui/markdown.js. Every uncached render (each new message,
// virtual-list scroll after a memo eviction, reconnect, thread reopen, quote)
// used to compile three fresh global RegExp objects for the inline-code,
// code-block and link sentinels. They are now built lazily once and shared,
// with lastIndex reset at access. No DOM, no deep diffs -- scalar assertions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    renderMarkdown,
    clearMarkdownCache,
    clearMarkdownPlaceholderRegexes,
    markdownPlaceholderRegexStats,
    getMarkdownPlaceholderRegexes,
} from '../../src/js/ui/markdown.js';

// Minimal DOM-free stub: sanitizeUrl resolves links against this origin.
globalThis.window = { location: { origin: 'https://plexichat.example' } };

test('placeholder regexes are built once across many uncached message renders', () => {
    clearMarkdownCache();
    clearMarkdownPlaceholderRegexes();
    assert.equal(markdownPlaceholderRegexStats.builds, 0, 'regexes start unbuilt');

    const first = getMarkdownPlaceholderRegexes();
    assert.equal(markdownPlaceholderRegexStats.builds, 1, 'first access builds the set once');
    assert.equal(first.inline.global, true, 'shared inline regex is global');
    assert.equal(first.block.global, true, 'shared block regex is global');
    assert.equal(first.link.global, true, 'shared link regex is global');

    for (let i = 0; i < 2000; i += 1) {
        clearMarkdownCache(); // force the uncached parser on every iteration
        renderMarkdown(`message ${i}: \`code${i}\` and [site](https://example.com/${i})`);
    }
    assert.equal(markdownPlaceholderRegexStats.builds, 1,
        '2000 uncached message renders must not rebuild the placeholder regexes');
    assert.equal(Object.is(getMarkdownPlaceholderRegexes(), first), true,
        'the exact same regex set object is reused');
});

test('hoisted regexes restore sentinels with identical, stateless output', () => {
    clearMarkdownCache();
    clearMarkdownPlaceholderRegexes();

    const inline = renderMarkdown('a `code` b');
    assert.match(inline, /<code class="md-inline-code">code<\/code>/);
    const block = renderMarkdown('```\ncode\n```');
    assert.match(block, /<pre class="md-code-block"/);
    assert.match(block, /<code>code<\/code>/);
    const link = renderMarkdown('[site](https://example.com/x)');
    assert.match(link, /<a href="https:\/\/example\.com\/x"/);

    const mixed = '`c` [site](https://example.com/x) and **b**';
    clearMarkdownCache();
    const a = renderMarkdown(mixed);
    clearMarkdownCache();
    const b = renderMarkdown(mixed);
    assert.equal(a, b, 'repeat uncached renders are identical (no lastIndex leak)');
    assert.equal(markdownPlaceholderRegexStats.builds, 1,
        'a mixed batch of renders still builds one regex set');
});
