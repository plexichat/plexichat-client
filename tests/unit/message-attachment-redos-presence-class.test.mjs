// Regression for two message-rendering weaknesses:
//  1. The `[Attachment: …](…)` marker regex used greedy `[^\]]+` / `[^)]+`
//     bodies that could swallow later markers. A long run of markers made every
//     candidate rescan to the end of the string and backtrack — O(n²) CPU on
//     the main thread (~7s for 16k repeats). The bodies now stop at the next
//     marker so the pass is linear.
//  2. Server-controlled presence status was echoed straight into `presence-dot`
//     CSS class names in both createMessageHTML() and updatePresenceInDOM().
//     A value like "online hidden admin-badge" injected arbitrary class tokens
//     (UI redressing) — the sink already hardened in members.js/user-panel.js/
//     websocket-dispatch.js, which the message module had missed. The status is
//     now restricted to the client's styled tokens at both sinks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Deterministic stand-ins for the app globals the renderers read.
globalThis.getAvatarColor = () => '#5865f2';
window.getAvatarColor = globalThis.getAvatarColor;
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.renderMarkdown = (text) => `<p>${String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
globalThis.AppState = {
    currentServer: null,
    currentUser: { id: 'u1' },
    servers: [],
    messages: {},
};
window.AppState = globalThis.AppState;

const { sanitizePresenceClass } = await import(
    '../../src/js/modules/messages/message-sanitize.js'
);
const { MessageParser } = await import(
    '../../src/js/modules/messages/message-parser.js'
);
await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-ui.js');
const MessageRenderer = window.MessageRenderer;
const MessageUI = window.MessageUI;
// renderMessageContent() resolves these as bare globals; expose them so the
// production attachment/emoji branches are exercised, not just the fallback.
globalThis.MessageRenderer = MessageRenderer;

const BASE_MESSAGE = {
    id: 'm1',
    author_id: 'u2',
    author_username: 'Bob',
    content: 'hello',
    created_at: 1718452800000,
};

test('attachment marker parsing stays linear on long runs of markers', () => {
    // 20k markers took seconds before the fix and now complete in well under a
    // tenth of a second. A generous budget keeps the assertion non-flaky while
    // still failing hard on the quadratic behaviour.
    for (const payload of [
        '[Attachment: '.repeat(20000),
        '[Attachment: x]('.repeat(20000),
    ]) {
        const started = Date.now();
        MessageParser.renderMessageContent(payload);
        const elapsed = Date.now() - started;
        assert.ok(
            elapsed < 1500,
            `parsing 20k attachment markers took ${elapsed}ms (quadratic backtracking)`,
        );
    }
});

test('attachment markers still render and the URL scheme gate is intact', () => {
    window.PLEXICHAT_API_URL = 'https://api.example/api/v1';
    const good = MessageParser.renderMessageContent(
        '[Attachment: report.pdf](https://cdn.example.com/a.pdf)',
    );
    assert.doesNotMatch(good, /\[Attachment:/, 'marker was consumed');
    assert.match(good, /attachment/, 'attachment still rendered');

    const bad = MessageParser.renderMessageContent(
        '[Attachment: payload.js](javascript:alert(1))',
    );
    assert.doesNotMatch(bad, /javascript:/, 'unsafe scheme never reaches the sink');
});

test('hostile presence status cannot inject CSS classes into a rendered row', () => {
    window.getAuthorPresence = () => 'online hidden injected-admin-badge';

    // Static sink: class="presence-dot ${...}" in createMessageHTML().
    const html = MessageRenderer.createMessageHTML(BASE_MESSAGE, false);
    const match = html.match(/class="presence-dot ([^"]*)"/);
    assert.ok(match, 'presence dot is rendered');
    assert.equal(match[1], 'offline', 'unknown tokens degrade to offline');
    assert.doesNotMatch(html, /presence-dot[^"]*\bhidden\b/);
    assert.doesNotMatch(html, /injected-admin-badge/);

    // In-place sink: dot.className in updatePresenceInDOM().
    const row = document.createElement('div');
    row.className = 'message';
    row.dataset.authorId = 'u2';
    row.innerHTML = '<span class="presence-dot online"></span>';
    document.body.appendChild(row);
    assert.equal(MessageUI.updatePresenceInDOM('u2'), 1);
    const dot = row.querySelector('.presence-dot');
    assert.equal(dot.className, 'presence-dot offline');
    assert.equal(dot.classList.contains('hidden'), false);
    assert.equal(dot.classList.contains('injected-admin-badge'), false);
    row.remove();
});

test('legitimate presence statuses still render their own class', () => {
    for (const status of ['online', 'idle', 'dnd', 'offline']) {
        assert.equal(sanitizePresenceClass(status), status);
    }
    for (const status of ['invisible', 'online hidden', '', null, undefined,
        'x" onmouseover="alert(1)']) {
        assert.equal(sanitizePresenceClass(status), 'offline');
    }

    window.getAuthorPresence = () => 'idle';
    const html = MessageRenderer.createMessageHTML(BASE_MESSAGE, false);
    assert.match(html, /class="presence-dot idle"/);
});
