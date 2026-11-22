// Commit 2: message parsing must stay inert against nested markup, event
// handlers and javascript:/data: URLs — even when an upstream helper is
// replaced or regresses. Exercises the real MessageParser output in a DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { stripDangerousMarkup, setSafeInnerHtml } = await import(
    '../../src/js/modules/messages/message-sanitize.js'
);

globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
window.EmojiPicker = globalThis.EmojiPicker;

const parse = (html) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    return host;
};
const count = (host, selector) => host.querySelectorAll(selector).length;

const PAYLOADS = [
    '<script>window.__parsePwned = true</script>',
    '<svg onload="window.__parsePwned = true"><path d="M0"/></svg>',
    '<img src=x onerror="window.__parsePwned = true">',
    '<a href="javascript:window.__parsePwned=true">click</a>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<a href="https://ok.example"><a href="javascript:alert(1)">nested</a></a>',
    '<math><mtext><table><mglyph><style><!--</style><img title="-->">'
        + '<img src=1 onerror=alert(1)></img></mglyph></table></mtext></math>',
];

test('renderMessageContent neutralises active markup from any source', () => {
    for (const payload of PAYLOADS) {
        const html = MessageParser.renderMessageContent(payload);
        const host = parse(html);
        assert.equal(window.__parsePwned, undefined, `payload executed: ${payload}`);
        assert.equal(count(host, 'script'), 0, payload);
        assert.equal(count(host, 'iframe'), 0, payload);
        assert.equal(count(host, 'svg'), 0, payload);
        assert.equal(count(host, 'img'), 0, payload);
        assert.equal(count(host, '[onerror]'), 0, payload);
        assert.equal(count(host, '[onload]'), 0, payload);
        assert.equal(count(host, 'a[href^="javascript:"]'), 0, payload);
        for (const anchor of host.querySelectorAll('a[href]')) {
            assert.equal(count(anchor, 'a[href]'), 0, 'nested live anchors');
        }
    }
});

test('custom emoji URLs are normalised and scheme-checked', () => {
    window.EmojiPicker.serverEmojis = [
        { id: '1', url: 'javascript:alert(1)' },
        { id: '2', url: 'data:text/html,<svg onload=alert(1)>' },
        { id: '3', url: '//evil.example/x.png' },
        { id: '4', url: 'https://cdn.example/ok.png' },
    ];
    MessageParser._emojiLookupServerId = null;
    MessageParser._emojiLookupMap = null;

    const bad = parse(MessageParser.renderMessageContent('<:a1:1> <:a2:2> <:a3:3>'));
    assert.equal(count(bad, 'img'), 0, 'unsafe emoji URLs never render as images');
    assert.match(bad.textContent, /:a1:/);

    const good = parse(MessageParser.renderEmoji('<:a4:4>'));
    const images = good.querySelectorAll('img');
    assert.equal(images.length, 1, 'a safe emoji URL still renders');
    assert.equal(images[0].getAttribute('src'), 'https://cdn.example/ok.png');
});

test('renderEmoji rejects a hostile lookup URL', () => {
    window.EmojiPicker.serverEmojis = [{ id: '9', url: 'JAVASCRIPT:alert(1)' }];
    MessageParser._emojiLookupServerId = null;
    MessageParser._emojiLookupMap = null;
    const host = parse(MessageParser.renderEmoji('<a:a9:9>'));
    assert.equal(count(host, 'img'), 0);
    assert.match(host.textContent, /:a9:/);
});

test('a compromised markdown helper cannot inject live markup', () => {
    // Simulate an upstream regression where renderMarkdown returns raw HTML
    // instead of escaped text. The parser's second layer must still win.
    globalThis.renderMarkdown = (text) => text;
    try {
        const host = parse(MessageParser.renderMessageContent(
            '<svg onload="window.__parsePwned=true">x</svg>'
            + '<a href="JaVaScRiPt:alert(1)">y</a>'
            + '<a href="https://ok.example"><a href="javascript:alert(2)">z</a></a>',
        ));
        assert.equal(window.__parsePwned, undefined);
        assert.equal(count(host, 'svg'), 0);
        assert.equal(count(host, '[onload]'), 0);
        assert.equal(count(host, 'a[href^="javascript:"]'), 0, 'mixed-case scheme');
        for (const anchor of host.querySelectorAll('a[href]')) {
            assert.equal(count(anchor, 'a[href]'), 0, 'nested live anchors');
        }
    } finally {
        delete globalThis.renderMarkdown;
    }
});

test('invite embed markup is scrubbed before it reaches a container', () => {
    const container = document.createElement('div');
    container.id = 'invite-scrub-target';
    document.body.appendChild(container);
    setSafeInnerHtml(container, stripDangerousMarkup(
        '<div><svg onload="alert(1)">x</svg><a href="javascript:alert(2)">join</a></div>',
    ));
    assert.equal(count(container, 'svg'), 0);
    assert.equal(count(container, '[onload]'), 0);
    assert.equal(count(container, 'a[href^="javascript:"]'), 0);
    container.remove();
});
