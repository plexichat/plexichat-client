// Perf regression: parsed message content is memoized by message id + edit
// revision, with a bounded cache and a guard for parser output that carries
// per-render random ids/timers. The parser is replaced with a counting spy so
// we can assert exactly how much real parsing work happens.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

let parseCalls = 0;
globalThis.MessageParser = {
    renderMessageContent(content) {
        parseCalls += 1;
        return content ? `PARSED(${String(content).replace(/[&<>]/g, '')})` : '';
    },
};

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = window.MessageRenderer;

const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeHtml;
globalThis.getAvatarInitials = () => 'A';
globalThis.getAvatarColor = () => 'hsl(0 0% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};

const CHANNEL = 'cache-chan';
globalThis.AppState = {
    currentUser: { id: 'user-1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    lastRead: {},
    messagingSettings: { read_receipts_enabled: true },
};
window.AppState = globalThis.AppState;

const msg = (id, content, extra = {}) => ({
    id, channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana',
    content, created_at: 1000, ...extra,
});

test.beforeEach(() => {
    MessageRenderer.clearContentCache();
    parseCalls = 0;
});

test('the cache key is message id + edit revision', () => {
    assert.equal(MessageRenderer.contentCacheKey(msg('m1', 'hi')), 'm1|1000');
    assert.equal(MessageRenderer.contentCacheKey(msg('m1', 'hi', { edited_at: 2000 })), 'm1|2000');
    assert.equal(MessageRenderer.contentCacheKey(msg('m2', 'hi')), 'm2|1000');
});

test('repeated renders of the same revision parse once', () => {
    const m = msg('a', 'same body');
    assert.equal(MessageRenderer.getParsedContent(m), 'PARSED(same body)');
    assert.equal(MessageRenderer.getParsedContent(m), 'PARSED(same body)');
    assert.equal(MessageRenderer.getParsedContent(msg('a', 'same body')), 'PARSED(same body)');
    assert.equal(parseCalls, 1, 'parser called once for id+revision');
});

test('an edit revision bump re-parses, and stale content cannot be served', () => {
    const m = msg('b', 'v1');
    MessageRenderer.getParsedContent(m);
    MessageRenderer.getParsedContent(msg('b', 'v1', { edited_at: 2000 }));
    assert.equal(parseCalls, 2, 'new revision re-parses');

    // Same id + revision, but the source changed (e.g. decrypted later).
    MessageRenderer.getParsedContent(msg('b', 'v2', { edited_at: 2000 }));
    assert.equal(parseCalls, 3, 'content change invalidates the cached html');
});

test('rendered message HTML goes through the cache', () => {
    const m = msg('c', 'from the renderer');
    MessageRenderer.createMessageHTML(m, false);
    MessageRenderer.createMessageHTML(m, false);
    assert.equal(parseCalls, 1, 'createMessageHTML reuses parsed content');
});

test('the cache is bounded and evicts oldest-first', () => {
    const max = MessageRenderer.CONTENT_CACHE_MAX;
    for (let i = 0; i < max + 40; i += 1) {
        MessageRenderer.getParsedContent(msg(`bulk-${i}`, `body ${i}`));
    }
    assert.equal(MessageRenderer._contentCache.size, max, 'cache never exceeds its bound');
    assert.equal(MessageRenderer._contentCache.has('bulk-0'), false, 'oldest entries evicted');
    assert.equal(parseCalls, max + 40, 'every distinct message was parsed once');
});

test('content with random-id placeholders is never cached', () => {
    const rich = msg('rich', 'see https://example.com/pic.jpg');
    MessageRenderer.getParsedContent(rich);
    MessageRenderer.getParsedContent(rich);
    assert.equal(parseCalls, 2, 'inline-image markup re-parses so timers match fresh nodes');
    assert.equal(MessageRenderer._contentCache.size, 0);
});
