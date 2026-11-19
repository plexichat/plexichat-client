// Regression: two message-rendering regexes had O(n^2) catastrophic
// backtracking on user-controlled chat content, freezing the main thread.
//
//  1. renderMarkdown()'s link matcher used `[^\]]+` for the label, which also
//     matched `[`. A message of many `[` characters made every candidate
//     start scan to the end of the string and backtrack (50k chars took ~4s).
//     The label now excludes `[` so each attempt is bounded.
//  2. renderMessageContent()'s inline-image matcher used `[^\s<"']+` for the
//     URL body, swallowing every `http://` in a token before backtracking to
//     find `\.(jpg|...)` (20k `http://` tokens took ~6s). The body is now a
//     tempered token that stops at the next scheme, making the pass linear.
//
// Both fixes only narrow what is *parsed*; every emitted href/src still goes
// through sanitizeUrl()/_normalizeMediaUrl(), which the second half of this
// file pins so the ReDoS fix cannot be mistaken for a weakened URL check.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = { currentServer: { id: 's1' }, servers: [], currentUser: { id: 'me' } };

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
window.sanitizeUrl = sanitize.sanitizeUrl;
window.sanitizeCssColor = sanitize.sanitizeCssColor;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');

// The inline-image path schedules loadSecureMedia() via setTimeout; stub it so
// the regression test does not leave polling timers behind.
MessageParser.loadSecureMedia = () => {};

function elapsedMs(fn) {
    const start = process.hrtime.bigint();
    fn();
    return Number(process.hrtime.bigint() - start) / 1e6;
}

test('renderMarkdown is linear on a long run of unmatched "[" (ReDoS)', () => {
    const input = '['.repeat(50000);
    const ms = elapsedMs(() => renderMarkdown(input));
    assert.ok(ms < 2000, `renderMarkdown on 50k "[" took ${ms.toFixed(0)}ms (expected < 2000ms)`);
});

test('renderMessageContent is linear on many http:// tokens (ReDoS)', () => {
    const input = 'http://a'.repeat(30000);
    const ms = elapsedMs(() => MessageParser.renderMessageContent(input));
    assert.ok(ms < 2500, `renderMessageContent on 30k http:// tokens took ${ms.toFixed(0)}ms (expected < 2500ms)`);
});

test('ReDoS fixes did not weaken link parsing or the URL scheme gate', () => {
    const link = renderMarkdown('[site](https://example.com/x)');
    assert.match(link, /<a href="https:\/\/example\.com\/x"/);
    assert.match(link, />site<\/a>/);

    const js = renderMarkdown('[x](javascript:alert(1))');
    assert.doesNotMatch(js, /<a /, 'javascript: markdown links must stay inert');

    const img = MessageParser.renderMessageContent('see http://cdn.example.com/pic.jpg now');
    assert.match(img, /inline-image/, 'image URLs are still auto-embedded');
    assert.match(img, /<img/, 'image URLs still produce an <img>');
});
