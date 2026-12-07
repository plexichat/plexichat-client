// Commit 1 audit: every HTML sink in src/js/modules/messages is fed only by
// the canonical escapers from ui/sanitize.js (re-exported through the
// module's message-sanitize.js facade), and no innerHTML assignment carries a
// raw template interpolation any more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/modules/messages/message-actions.js');
await import('../../src/js/modules/messages/message-ui.js');

const CHANNEL = 'esc-sinks';
const state = {
    currentUser: { id: 'u1' },
    currentChannel: { id: CHANNEL },
    messages: { [CHANNEL]: [] },
    lastRead: {},
    messagingSettings: {},
    currentServer: null,
    relationships: [],
    members: {},
};
globalThis.AppState = state;
window.AppState = state;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
// Deliberately hostile stand-in: the renderer must escape whatever the
// avatar helpers hand it instead of trusting them.
globalThis.getAvatarInitials = () => '<img src=x onerror=alert(1)>';
globalThis.getAvatarColor = () => 'red" onmouseover="alert(1)';
globalThis.loadAvatarByUserId = () => {};

const parse = (html) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    return host;
};

// A template interpolation on an innerHTML line is safe only when the whole
// expression is wrapped in a canonical escaper/sanitiser re-exported from
// ui/sanitize.js via the messages facade (escapeAttribute/escapeHtml/...).
// A bare `${value}` is the classic stored-XSS sink and must still be rejected.
const SAFE_HTML_WRAPPER = /^(?:escapeHtml|escapeAttribute|escapeCssSelector|sanitizeUrl|sanitizeCssColor|sanitizeMessageHtml|stripDangerousMarkup|setSafeInnerHtml)\s*\(/;

function unsafeInterpolations(line) {
    const unsafe = [];
    const re = /\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g;
    for (const match of line.matchAll(re)) {
        const expression = match[1].trim();
        if (!SAFE_HTML_WRAPPER.test(expression)) unsafe.push(expression);
    }
    return unsafe;
}

test('source audit: no innerHTML assignment interpolates an unescaped value', () => {
    const dir = fileURLToPath(new URL('../../src/js/modules/messages/', import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith('.js') && name !== 'message-sanitize.js');
    for (const name of files) {
        const source = readFileSync(`${dir}${name}`, 'utf8');
        source.split('\n').forEach((line, index) => {
            if (/\.innerHTML\s*=/.test(line)) {
                const unsafe = unsafeInterpolations(line);
                assert.deepEqual(unsafe, [],
                    `${name}:${index + 1} interpolates unescaped value(s) into a raw innerHTML sink: ${unsafe.join(', ')}`);
            }
        });
    }
});

test('source audit still rejects a raw innerHTML interpolation', () => {
    assert.deepEqual(
        unsafeInterpolations('modal.innerHTML = `<b>${user.content}</b>`;'),
        ['user.content'],
        'raw interpolation must keep failing the guard',
    );
    assert.deepEqual(
        unsafeInterpolations('modal.innerHTML = `<b>${escapeHtml(user.content)}</b>`;'),
        [],
        'canonical escaper wrapper is the authoritative safe pattern',
    );
});

test('message parser escapes hostile content before any markup is produced', () => {
    const html = MessageParser.renderMessageContent(
        '<script>window.__sinkPwned = true</script><img src=x onerror=alert(1)>',
    );
    const host = parse(html);
    assert.equal(window.__sinkPwned, undefined);
    assert.equal(host.querySelectorAll('script').length, 0);
    assert.equal(host.querySelectorAll('img').length, 0);
    assert.equal(host.querySelectorAll('[onerror]').length, 0);
    assert.match(host.textContent, /<script>/);
});

test('message renderer escapes author fields, initials and avatar colour', () => {
    const message = {
        id: 'm" onerror="alert(1)',
        channel_id: CHANNEL,
        author_id: 'a" onmouseover="alert(2)',
        author_username: '<script>alert(3)</script>',
        content: 'hello',
        created_at: Date.now(),
    };
    state.messages[CHANNEL] = [message];
    const el = MessageRenderer.createMessageElement(message, [message], 0, {});
    assert.equal(el.querySelectorAll('script').length, 0);
    assert.equal(el.querySelectorAll('img').length, 0, 'hostile initials must stay escaped text');
    assert.equal(el.querySelectorAll('[onerror]').length, 0);
    assert.equal(el.querySelectorAll('[onmouseover]').length, 0);
    assert.equal(el.dataset.messageId, message.id, 'attribute survives exactly once escaped');
    assert.match(el.querySelector('.message-text').textContent, /hello/);
});

test('pinned-message modal escapes message fields', () => {
    document.body.innerHTML = '';
    window.MessageActions.showPinnedMessagesModal([{
        id: 'p1" onclick="alert(1)',
        author_username: '<img src=x onerror=alert(2)>',
        content: '<script>alert(3)</script>',
        created_at: Date.now(),
    }]);
    const list = document.getElementById('pinned-messages-list');
    assert.ok(list);
    assert.equal(list.querySelectorAll('script').length, 0);
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.equal(list.querySelectorAll('[onclick]').length, 0);
    assert.equal(list.querySelectorAll('[onerror]').length, 0);
});

test('search results escape snippet, highlight and identifiers', () => {
    const container = document.createElement('div');
    container.id = 'search-results';
    document.body.appendChild(container);
    window.MessageUI.renderSearchResults([{
        id: 's1" onmouseover="alert(1)',
        channel_id: 'c1" onfocus="alert(2)',
        author_username: '<script>alert(3)</script>',
        content: '<svg onload=alert(4)>body</svg>',
        created_at: Date.now(),
    }]);
    assert.equal(container.querySelectorAll('script').length, 0);
    assert.equal(container.querySelectorAll('svg').length, 0);
    assert.equal(container.querySelectorAll('[onload]').length, 0);
    assert.equal(container.querySelectorAll('[onmouseover]').length, 0);
    assert.equal(container.querySelectorAll('[onfocus]').length, 0);
    container.remove();
});

test('secure text preview escapes remote file content', async () => {
    const el = document.createElement('pre');
    el.id = 'preview-escape-sink';
    document.body.appendChild(el);
    window.PlexiAPI = {
        fetchMediaSecure: async () => ({
            url: 'blob:stub',
            blob: { text: async () => '<svg onload=alert(1)>file' },
        }),
    };
    await MessageParser.loadSecureMedia(el.id, '/api/v1/media/x.txt', 'text');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(el.querySelectorAll('svg').length, 0);
    assert.equal(el.querySelectorAll('[onload]').length, 0);
    assert.match(el.textContent, /<svg onload=alert\(1\)>file/);
    el.remove();
});
