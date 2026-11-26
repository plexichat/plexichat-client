// Perf regression: stripDangerousMarkup() parses the finished message HTML
// into an inert <template> and walks every element on EVERY render — by far
// the most expensive single step in a message paint. It is a pure function of
// its input string, so identical markup is scrubbed once and reused. This
// pins the bounded LRU, the FULL-string key, the size guard, output parity
// with the un-memoized scrubber, and that the XSS/URL guards still run.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const {
    stripDangerousMarkup,
    stripDangerousMarkupUncached,
    clearStripMemo,
    stripMemoCache,
    stripMemoStats,
    STRIP_MEMO_CAP,
    STRIP_MEMO_MAX_KEY_LENGTH,
} = await import('../../src/js/modules/messages/message-sanitize.js');

// Set up the real renderMessageContent hot path for the end-to-end test.
globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
window.EmojiPicker = globalThis.EmojiPicker;
const { renderMarkdown, clearMarkdownCache } = await import('../../src/js/ui/markdown.js');
globalThis.renderMarkdown = renderMarkdown;
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

function reset() {
    clearStripMemo();
    clearMarkdownCache();
}

const PAYLOAD = '<p>hi <strong>bob</strong> <a href="javascript:alert(1)" onclick="alert(2)">x</a>'
    + ' <script>alert(3)</script></p>';

test('identical HTML is scrubbed once then served from the memo', () => {
    reset();
    const reference = stripDangerousMarkupUncached(PAYLOAD);
    const first = stripDangerousMarkup(PAYLOAD);
    assert.equal(first, reference, 'memoized output is byte-identical to the full scrub');
    assert.equal(stripMemoStats.misses, 1);
    assert.equal(stripMemoStats.hits, 0);
    assert.equal(stripMemoCache.size, 1);

    const second = stripDangerousMarkup(PAYLOAD);
    assert.equal(second, first);
    assert.equal(stripMemoStats.misses, 1, 'a hit must not re-run the DOM scrub');
    assert.equal(stripMemoStats.hits, 1);
    assert.equal(stripMemoCache.size, 1);
});

test('full guard still executes: active markup and javascript: URLs stay inert', () => {
    reset();
    for (const html of [stripDangerousMarkup(PAYLOAD), stripDangerousMarkup(PAYLOAD)]) {
        assert.equal(html.includes('<script'), false, 'script element removed');
        assert.equal(html.includes('<a href="javascript:'), false, 'javascript: href removed');
        assert.equal(html.includes('onclick'), false, 'event handler removed');
        assert.equal(html.includes('<strong>bob</strong>'), true, 'safe markup survives');
    }
    const host = document.createElement('div');
    host.innerHTML = stripDangerousMarkup(PAYLOAD);
    assert.equal(host.querySelectorAll('script').length, 0);
    assert.equal(host.querySelectorAll('[onclick]').length, 0);
    assert.equal(host.querySelectorAll('a[href^="javascript:"]').length, 0);
    assert.equal(host.querySelectorAll('strong').length, 1);
});

test('key is the FULL input string, not a prefix', () => {
    reset();
    const a = '<p>shared <b>prefix</b> tail-AAAA</p>';
    const b = '<p>shared <b>prefix</b> tail-BBBB</p>';
    stripDangerousMarkup(a);
    stripDangerousMarkup(b);
    assert.equal(stripMemoCache.size, 2, 'distinct tails are distinct entries');
    assert.notEqual(stripDangerousMarkup(a), stripDangerousMarkup(b));
});

test('memo is bounded and evicts least-recently-used entries', () => {
    reset();
    const total = STRIP_MEMO_CAP + 30;
    for (let i = 0; i < total; i++) stripDangerousMarkup(`<p>unique ${i}</p>`);
    assert.equal(stripMemoCache.size, STRIP_MEMO_CAP, 'cache never grows past its cap');
    assert.equal(stripMemoCache.has('<p>unique 0</p>'), false, 'oldest entries evicted');
    assert.equal(stripMemoStats.evictions, total - STRIP_MEMO_CAP);

    // A hot key refreshed on hit survives a fresh wave of inserts.
    const hot = '<p>hot <em>entry</em></p>';
    stripDangerousMarkup(hot);
    stripDangerousMarkup(hot); // hit -> refresh recency
    const hitsBefore = stripMemoStats.hits;
    for (let i = 0; i < STRIP_MEMO_CAP - 1; i++) stripDangerousMarkup(`<p>filler ${i}</p>`);
    stripDangerousMarkup(hot);
    assert.equal(stripMemoStats.hits, hitsBefore + 1, 'hot entry survived eviction');
});

test('oversized inputs are scrubbed in full but never retained', () => {
    reset();
    const big = '<p>' + 'a'.repeat(STRIP_MEMO_MAX_KEY_LENGTH) + '<script>alert(1)</script></p>';
    const out = stripDangerousMarkup(big);
    assert.equal(out.includes('<script'), false, 'oversized payload is still fully scrubbed');
    assert.equal(stripMemoCache.size, 0, 'oversized payload is not cached');
    assert.equal(stripMemoStats.skipped, 1);
});

test('markup-free text short-circuits without touching the memo', () => {
    reset();
    assert.equal(stripDangerousMarkup('just text, no tags'), 'just text, no tags');
    assert.equal(stripMemoCache.size, 0);
    assert.equal(stripMemoStats.misses, 0);
    assert.equal(stripMemoStats.hits, 0);
});

test('renderMessageContent reuses the same scrubbed HTML on repeat renders', () => {
    // End-to-end: the memo is wired into the real parser hot path and a second
    // render of the same body skips the expensive DOM scrub entirely.
    reset();
    const src = 'hello **world** and *friends*';
    const first = MessageParser.renderMessageContent(src);
    assert.equal(stripMemoStats.misses, 1, 'first render scrubs once');
    const second = MessageParser.renderMessageContent(src);
    assert.equal(second, first, 'render output is stable');
    assert.equal(stripMemoStats.hits, 1, 'second render hits the strip memo');
    assert.equal(stripMemoStats.misses, 1, 'second render did not re-scrub');
});
