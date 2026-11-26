// Sanitizer-completeness regression for the markdown/message rendering path.
//
// The renderer escapes raw text first (ui/sanitize.js::escapeHtml) and gates
// every markdown-link href through sanitizeUrl() before interpolating it with
// escapeAttribute(). This test pins that behaviour against encoding tricks
// and URL-scheme variants that have historically bypassed weaker gates:
//
//  * HTML-entity-encoded schemes (jav&#x61;script:, javascript&colon;)
//  * Unicode / NFKC look-alike schemes (full-width ｊａｖａｓｃｒｉｐｔ:)
//  * control characters the WHATWG URL parser strips (java\tscript:)
//  * protocol-relative and backslash authorities (//host, /\host, \\host)
//  * attribute-context breakout attempts (https://ok"onmouseover="alert(1))
//  * the non-http script/data schemes (data:, vbscript:)
//
// A payload must never produce a live anchor/img with a scriptable href/src,
// an event-handler attribute, or an active element. Safe http(s) links must
// keep working so the checks are not simply rejecting everything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = { currentServer: null, currentUser: { id: 'u1' }, servers: [] };
window.AppState = globalThis.AppState;
globalThis.EmojiPicker = { serverEmojis: [] };
window.EmojiPicker = globalThis.EmojiPicker;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { isUnsafeUrlValue } = await import(
    '../../src/js/modules/messages/message-sanitize.js'
);

// renderMessageContent resolves a bare `renderMarkdown` global in the app.
globalThis.renderMarkdown = renderMarkdown;
window.renderMarkdown = renderMarkdown;

const DANGEROUS_PROTOCOLS = ['javascript:', 'data:', 'vbscript:', 'file:'];
const ACTIVE_TAGS = [
    'SCRIPT', 'IFRAME', 'SVG', 'OBJECT', 'EMBED', 'FORM', 'MATH',
    'STYLE', 'LINK', 'META', 'BASE', 'TEMPLATE',
];

function assertInert(html, label) {
    const host = document.createElement('div');
    host.innerHTML = html;
    for (const el of host.querySelectorAll('*')) {
        assert.ok(!ACTIVE_TAGS.includes(el.tagName), `${label}: active <${el.tagName}>`);
        for (const attr of [...el.attributes]) {
            const name = attr.name.toLowerCase();
            assert.ok(!name.startsWith('on'), `${label}: event handler ${name}`);
            if (['href', 'src', 'srcdoc', 'formaction', 'xlink:href'].includes(name)) {
                const value = attr.value;
                assert.ok(!isUnsafeUrlValue(value), `${label}: unsafe ${name}="${value}"`);
                let protocol = '';
                try { protocol = new URL(value, 'https://plexichat.example').protocol; }
                catch { /* unparsable values are inert */ }
                assert.ok(!DANGEROUS_PROTOCOLS.includes(protocol), `${label}: ${name} resolves to ${protocol}`);
            }
        }
    }
}

// Concrete encoded / variant payloads for both markdown-link and raw-HTML
// contexts. Each is checked through renderMarkdown() *and* the full
// renderMessageContent() pipeline.
const URL_PAYLOADS = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'jav&#x61;script:alert(1)',
    'javascript&colon;alert(1)',
    '&#106;avascript:alert(1)',
    'jav&amp;#x61;script:alert(1)',
    'ｊａｖａｓｃｒｉｐｔ:alert(1)',
    'ｊａｖａｓｃｒｉｐｔ：alert(1)',
    'java\u0009script:alert(1)',
    'java\u000Ascript:alert(1)',
    '\u0000javascript:alert(1)',
    'data:text/html,<svg onload=alert(1)>',
    'vbscript:msgbox(1)',
    '//evil.example/x',
    '/\\evil.example/x',
    '\\\\evil.example/x',
    'https://ok.example"onmouseover="alert(1)',
    "https://ok.example'onmouseover='alert(1)",
];

const contexts = [
    (u) => `[click](${u})`,
    (u) => `![img](${u})`,
    (u) => `[Attachment: f.txt](${u})`,
    (u) => `<a href="${u}">click</a>`,
    (u) => `<img src="${u}">`,
    (u) => `**${u}** _${u}_ ~~${u}~~ \`${u}\``,
];

test('encoded / variant URL payloads stay inert in markdown output', () => {
    for (const u of URL_PAYLOADS) {
        for (const build of contexts) {
            const source = build(u);
            assertInert(renderMarkdown(source), `markdown ${JSON.stringify(source)}`);
        }
    }
});

test('encoded / variant URL payloads stay inert through renderMessageContent', () => {
    for (const u of URL_PAYLOADS) {
        for (const build of contexts) {
            const source = build(u);
            assertInert(MessageParser.renderMessageContent(source), `message ${JSON.stringify(source)}`);
        }
    }
    MessageParser._cancelMediaRetryTimers();
});

test('the checks do not weaken legitimate http(s) links', () => {
    const html = renderMarkdown('[site](https://example.com/x?a=1&b=2)');
    const host = document.createElement('div');
    host.innerHTML = html;
    const anchor = host.querySelector('a');
    assert.ok(anchor, 'a safe link still renders');
    assert.equal(anchor.getAttribute('href'), 'https://example.com/x?a=1&b=2');
    assert.equal(anchor.getAttribute('target'), '_blank');
    assert.match(anchor.getAttribute('rel'), /noopener/);
});

test('a full-width / entity scheme never becomes a scriptable href', () => {
    for (const payload of [
        '[x](ｊａｖａｓｃｒｉｐｔ:alert(1))',
        '[x](jav&#x61;script:alert(1))',
        '[x](javascript&colon;alert(1))',
    ]) {
        const host = document.createElement('div');
        host.innerHTML = renderMarkdown(payload);
        for (const anchor of host.querySelectorAll('a[href]')) {
            const protocol = new URL(anchor.getAttribute('href'), 'https://plexichat.example').protocol;
            assert.ok(!DANGEROUS_PROTOCOLS.includes(protocol), payload);
        }
    }
});
