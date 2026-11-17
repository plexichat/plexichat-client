// Commit 3: embeds, attachments and polls are filtered through an explicit
// tag/attribute allowlist. Tests cover both the shared helper directly and
// the public renderer entry points that produce this markup.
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

const { sanitizeMessageHtml, sanitizeStyleValue } = await import(
    '../../src/js/modules/messages/message-sanitize.js'
);
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');

globalThis.AppState = {
    currentServer: null,
    currentUser: { id: 'u1' },
    servers: [],
    messages: {},
};
window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
window.EmojiPicker = globalThis.EmojiPicker;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.getAvatarColor = () => '#5865f2';
window.getAvatarColor = globalThis.getAvatarColor;

const parse = (html) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    return host;
};
const count = (host, selector) => host.querySelectorAll(selector).length;

test('allowlist keeps the tags/attributes the UI emits', () => {
    const clean = '<div class="message-embed" data-message-id="m1">'
        + '<a href="https://ok.example" target="_blank" rel="noopener">ok</a>'
        + '<img src="/api/v1/media/x.png" alt="pic" loading="lazy">'
        + '<svg viewBox="0 0 24 24"><path d="M0 0"></path></svg>'
        + '<button type="button" data-poll-id="p1">Vote</button></div>';
    const sanitized = sanitizeMessageHtml(clean);
    assert.equal(sanitized, clean, 'clean markup is returned byte-for-byte');
});

test('allowlist drops scripts, handlers, forbidden tags and unsafe URLs', () => {
    const dirty = '<div class="x" onclick="alert(1)" data-attachment-hash="ok">'
        + '<script>alert(2)</script><iframe src="https://evil.example"></iframe>'
        + '<svg onload="alert(3)"><animate onbegin="alert(4)"></animate></svg>'
        + '<a href="javascript:alert(5)" style="color:red">x</a>'
        + '<img src="data:text/html,<svg onload=alert(6)>" onerror="alert(7)">'
        + '<form action="/steal"><input type="text"></form></div>';
    const host = parse(sanitizeMessageHtml(dirty));
    assert.equal(count(host, 'script'), 0);
    assert.equal(count(host, 'iframe'), 0);
    assert.equal(count(host, 'form'), 0);
    assert.equal(count(host, 'animate'), 0);
    assert.equal(count(host, '[onclick]'), 0);
    assert.equal(count(host, '[onload]'), 0);
    assert.equal(count(host, '[onbegin]'), 0);
    assert.equal(count(host, '[onerror]'), 0);
    assert.equal(count(host, 'a[href^="javascript:"]'), 0);
    assert.equal(count(host, 'img[src^="data:"]'), 0);
    assert.equal(host.querySelector('div').getAttribute('class'), 'x');
    assert.equal(host.querySelector('div').getAttribute('data-attachment-hash'), 'ok');
});

test('inline styles are reduced to the safe property subset', () => {
    assert.equal(
        sanitizeStyleValue('border-left-color:#5865f2;max-width:100%;object-fit:contain'),
        'border-left-color: #5865f2; max-width: 100%; object-fit: contain',
    );
    assert.equal(sanitizeStyleValue('width:expression(alert(1));color:red" onclick="x'), '');
    const host = parse(sanitizeMessageHtml(
        '<div style="border-left-color:#5865f2;background:url(javascript:alert(1));position:fixed;top:0"></div>',
    ));
    assert.equal(host.querySelector('div').getAttribute('style'), 'border-left-color: #5865f2');
});

test('generic embeds cannot smuggle markup through metadata', () => {
    const host = parse(MessageParser.renderGenericEmbed({
        type: 'rich',
        title: '<svg onload=alert(1)>title',
        description: '<img src=x onerror=alert(2)>desc',
        color: 'red;position:fixed',
        thumbnail: { url: 'javascript:alert(3)' },
        image: { url: 'data:text/html,x' },
        footer: { text: '<script>alert(4)</script>' },
        fields: [{ name: '<b>name</b>', value: '<i>value</i>', inline: true }],
    }));
    assert.equal(count(host, 'svg'), 0);
    assert.equal(count(host, 'img[src^="javascript:"]'), 0);
    assert.equal(count(host, 'img[src^="data:"]'), 0);
    assert.equal(count(host, 'script'), 0);
    assert.equal(count(host, '[onload]'), 0);
    assert.equal(count(host, '[onerror]'), 0);
    assert.match(host.textContent, /<svg onload=alert\(1\)>title/);
});

test('sticker and server-invite embeds sanitise URLs and titles', () => {
    const sticker = parse(MessageParser.renderStickerEmbed({
        url: 'javascript:alert(1)',
        title: '<img src=x onerror=alert(2)>',
    }));
    assert.equal(count(sticker, 'img[src^="javascript:"]'), 0);
    assert.equal(count(sticker, '[onerror]'), 0);

    const invite = parse(MessageParser.renderServerInviteEmbed({
        server_name: '<svg onload=alert(1)>srv',
        description: '<script>alert(2)</script>',
        invite_code: 'abc" onclick="alert(3)',
        server_id: 's1" onmouseover="alert(4)',
        thumbnail: { url: 'data:text/html,x' },
        color: 0x5865f2,
    }));
    assert.equal(count(invite, 'svg'), 0);
    assert.equal(count(invite, 'script'), 0);
    assert.equal(count(invite, '[onclick]'), 0);
    assert.equal(count(invite, '[onmouseover]'), 0);
    assert.equal(count(invite, 'img[src^="data:"]'), 0);
});

test('attachments are allowlist-sanitised and keep safe download links', () => {
    const host = parse(MessageRenderer.renderAttachment(
        'report"><svg onload=alert(1)>.txt',
        '/api/v1/media/attachments/1?x=" onclick="alert(2)',
        'hash" onmouseover="alert(3)',
    ));
    // Attachment cards legitimately contain inline SVG icons; the allowlist
    // keeps them but strips every event-handler attribute.
    assert.equal(count(host, '[onclick]'), 0);
    assert.equal(count(host, '[onmouseover]'), 0);
    assert.equal(count(host, '[onload]'), 0);
    assert.equal(count(host, 'svg [onload], svg [onbegin]'), 0);
    const links = host.querySelectorAll('a[href]');
    assert.ok(links.length > 0, 'a safe download link is still rendered');
    for (const link of links) {
        assert.doesNotMatch(link.getAttribute('href'), /^javascript:/i);
    }
});

test('poll option text and badge markup are sanitised', () => {
    const host = parse(MessageParser.renderPoll({
        poll: {
            id: 'p1',
            question: '<svg onload=alert(1)>Question?',
            options: [{ id: 'o1', text: '<img src=x onerror=alert(2)>Yes' }],
            allow_multiple_choice: false,
            total_votes: 3,
        },
        poll_results: { options: [{ id: 'o1', vote_count: 3 }], total_votes: 3 },
    }));
    assert.equal(count(host, 'svg'), 0);
    assert.equal(count(host, '[onload]'), 0);
    assert.equal(count(host, '[onerror]'), 0);
    assert.match(host.textContent, /Question\?/);
});
