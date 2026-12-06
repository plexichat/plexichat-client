// Commit 5: regression fixtures for three message-rendering XSS families —
// DOM clobbering, svg/onload and Unicode/entity-obfuscated schemes. Each
// payload is run through the real public renderers and the shared allowlist
// helper; no fixture may ever produce a live handler or URL.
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

const { isUnsafeUrlValue, sanitizeMessageHtml } = await import(
    '../../src/js/modules/messages/message-sanitize.js'
);
const { MessageParser } = await import('../../src/js/modules/messages/message-parser.js');
const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');

globalThis.AppState = {
    currentServer: null, currentUser: { id: 'u1' }, servers: [], messages: {},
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

/** @type {{name: string, payload: string}[]} */
const DOM_CLOBBERING = [
    { name: 'img named getElementById', payload: '<img name="getElementById" src=x onerror=alert(1)>' },
    { name: 'form/input shadows document properties', payload: '<form id="test"><input name="innerHTML" id="cookie"></form>' },
    { name: 'anchor named PlexiAPI', payload: '<a name="PlexiAPI" href="javascript:alert(1)">x</a>' },
    { name: 'named embed targets window.location', payload: '<embed name="location" src="javascript:alert(1)">' },
];

const SVG_ONLOAD = [
    { name: 'svg/onload', payload: '<svg/onload=alert(1)>' },
    { name: 'svg with path and onload', payload: '<svg><path d="M0" onload="alert(1)"></path></svg>' },
    { name: 'svg script child', payload: '<svg><script>alert(1)</script></svg>' },
    { name: 'svg animate onbegin', payload: '<svg><animate onbegin="alert(1)" attributeName="x"></animate></svg>' },
    { name: 'uppercase img onerror', payload: '<IMG SRC=x ONERROR=alert(1)>' },
    { name: 'svg foreignObject', payload: '<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>' },
];

const UNICODE_OBFUSCATION = [
    { name: 'fullwidth scheme', url: 'ｊａｖａｓｃｒｉｐｔ:alert(1)' },
    { name: 'numeric entity in scheme', url: 'jav&#x61;script:alert(1)' },
    { name: 'hex entity colon', url: 'javascript&#58;alert(1)' },
    { name: 'tab inside scheme', url: 'java\tscript:alert(1)' },
    { name: 'newline inside scheme', url: 'java\nscript:alert(1)' },
    { name: 'mixed case', url: 'JaVaScRiPt:alert(1)' },
    { name: 'null byte inside scheme', url: 'java\u0000script:alert(1)' },
    { name: 'data URL', url: 'data:text/html,<svg onload=alert(1)>' },
    { name: 'vbscript URL', url: 'vbscript:msgbox(1)' },
];

test('DOM clobbering payloads cannot create named elements or shadow globals', () => {
    const originalGetElementById = document.getElementById;
    const originalApi = window.PlexiAPI;
    for (const fixture of DOM_CLOBBERING) {
        const fromParser = parse(MessageParser.renderMessageContent(fixture.payload));
        const fromAllowlist = parse(sanitizeMessageHtml(fixture.payload));
        for (const host of [fromParser, fromAllowlist]) {
            // Active/clobbering elements never survive; a plain <img> may,
            // but it must not carry a `name` (clobbering) or a handler.
            assert.equal(count(host, 'form, input, embed'), 0, fixture.name);
            assert.equal(count(host, '[name]'), 0, fixture.name);
            assert.equal(count(host, '[onerror]'), 0, fixture.name);
            assert.equal(count(host, 'a[href^="javascript:"]'), 0, fixture.name);
        }
    }
    assert.equal(document.getElementById, originalGetElementById);
    assert.equal(window.PlexiAPI, originalApi);
});

test('svg/onload payloads are inert after parsing and sanitising', () => {
    for (const fixture of SVG_ONLOAD) {
        const host = parse(sanitizeMessageHtml(MessageParser.renderMessageContent(fixture.payload)));
        assert.equal(count(host, 'script'), 0, fixture.name);
        assert.equal(count(host, 'svg'), 0, fixture.name);
        assert.equal(count(host, '[onload]'), 0, fixture.name);
        assert.equal(count(host, '[onbegin]'), 0, fixture.name);
        assert.equal(count(host, '[onerror]'), 0, fixture.name);
        assert.equal(window.__fixturePwned, undefined, fixture.name);
    }
});

test('unicode/entity obfuscated schemes are rejected by every URL gate', () => {
    for (const fixture of UNICODE_OBFUSCATION) {
        assert.equal(isUnsafeUrlValue(fixture.url), true, fixture.name);
        assert.equal(MessageParser._isSafeUrl(fixture.url), false, fixture.name);
        assert.equal(MessageRenderer._normalizeMediaUrl(fixture.url), '', fixture.name);
        const host = parse(MessageParser.renderStickerEmbed({ url: fixture.url }));
        assert.equal(count(host, 'img[src^="javascript:"]'), 0, fixture.name);
        assert.equal(count(host, 'img[src^="data:"]'), 0, fixture.name);
    }
});

test('obfuscated URLs cannot survive an embed or attachment render', () => {
    for (const fixture of UNICODE_OBFUSCATION) {
        const embed = parse(MessageParser.renderGenericEmbed({
            title: 'link',
            url: fixture.url,
            image: { url: fixture.url },
        }));
        assert.equal(count(embed, '[href^="javascript:"]'), 0, fixture.name);
        assert.equal(count(embed, '[src^="javascript:"]'), 0, fixture.name);

        const attachment = parse(MessageRenderer.renderAttachment('file.png', fixture.url));
        assert.equal(count(attachment, '[href^="javascript:"]'), 0, fixture.name);
        assert.equal(count(attachment, '[src^="javascript:"]'), 0, fixture.name);
        assert.equal(count(attachment, '[onerror]'), 0, fixture.name);
    }
});
