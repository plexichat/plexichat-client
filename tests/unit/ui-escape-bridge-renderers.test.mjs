// Regression: renderMarkdown, EmojiPicker and StickerPicker interpolated
// untrusted text/attributes into innerHTML templates through the mutable
// `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl`
// bridges. Those bridges are plain writable globals installed as an import
// side effect; a page script or DOM clobbering can replace them with identity
// functions, which turned every message and every server-controlled
// emoji/sticker field into a stored-XSS sink. When a bridge was merely absent
// (a load order that skipped the UI barrel), rendering threw instead.
//
// All three renderers now call the statically imported helpers directly, just
// like `sanitizeUrl` was hardened earlier. These tests render with the bridges
// deliberately absent and clobbered so the fix stays non-vacuous.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A real origin is required: sanitizeUrl resolves against window.location.origin.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { renderMarkdown } = await import('../../src/js/ui/markdown.js');
const { EmojiPicker, StickerPicker } = await import('../../src/js/ui/pickers.js');

function assertNoBridges() {
    delete window.escapeHtml;
    delete window.escapeAttribute;
    delete window.sanitizeUrl;
    assert.equal(typeof window.escapeHtml, 'undefined', 'escape bridge must stay absent (non-vacuous)');
    assert.equal(typeof window.escapeAttribute, 'undefined', 'attribute bridge must stay absent (non-vacuous)');
    assert.equal(typeof window.sanitizeUrl, 'undefined', 'url bridge must stay absent (non-vacuous)');
}

function clobberBridges() {
    // Identity functions: if any renderer still reaches through the bridge,
    // the payload below is parsed as markup and the assertions fail.
    window.escapeHtml = (v) => String(v ?? '');
    window.escapeAttribute = (v) => String(v ?? '');
    window.sanitizeUrl = (v) => String(v ?? '');
}

const TEXT_PAYLOAD = '<img src=x onerror="globalThis.__pwned=1">';

test('markdown escapes message text with no escape bridge installed', () => {
    assertNoBridges();
    let html;
    assert.doesNotThrow(() => { html = renderMarkdown(TEXT_PAYLOAD); });
    assert.doesNotMatch(html, /<img/, 'payload markup is escaped, not injected');
    assert.match(html, /&lt;img/, 'the angle bracket is entity-encoded');
    const probe = document.createElement('div');
    probe.innerHTML = html;
    assert.equal(probe.querySelector('img'), null, 'no image element was created');
    assert.equal(probe.querySelector('[onerror]'), null, 'no event handler attribute was created');
    assert.equal(globalThis.__pwned, undefined);
});

test('markdown escapes message text even when the bridge is clobbered', () => {
    clobberBridges();
    const html = renderMarkdown(TEXT_PAYLOAD);
    assert.doesNotMatch(html, /<img/, 'clobbered bridge cannot reintroduce XSS');
    assert.match(html, /&lt;img/);
    assert.equal(globalThis.__pwned, undefined);
});

test('markdown escapes link labels even when the attribute bridge is clobbered', () => {
    clobberBridges();
    const html = renderMarkdown(`[${TEXT_PAYLOAD}](https://example.com/x)`);
    assert.doesNotMatch(html, /<img/, 'link label markup is escaped');
    assert.match(html, /&lt;img/);
    assert.match(html, /<a href="https:\/\/example\.com\/x"/, 'the link itself still renders');
});

function emojiHost() {
    let host = document.getElementById('emoji-picker');
    if (!host) {
        host = document.createElement('div');
        host.id = 'emoji-picker';
        document.body.appendChild(host);
    }
    return host;
}

test('server emoji fields stay escaped with no escape bridge installed', () => {
    assertNoBridges();
    emojiHost();
    EmojiPicker.init();
    EmojiPicker.serverEmojis = [{
        id: 'e1" onmouseover="globalThis.__pwned=1',
        name: TEXT_PAYLOAD,
        url: 'https://example.com/e.png',
        available: true,
    }];
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker._renderTabs();
    EmojiPicker._renderPicker();

    const grid = document.getElementById('emoji-grid');
    assert.ok(grid.querySelector('.emoji-item'), 'the emoji row rendered');
    assert.equal(grid.querySelector('[onmouseover]'), null, 'no attribute breakout');
    assert.equal(grid.querySelector('img[onerror]'), null, 'no injected image handler');
    assert.equal(grid.querySelectorAll('img').length, 1, 'only the intended thumbnail exists');
    assert.equal(globalThis.__pwned, undefined);
});

test('server emoji fields stay escaped when bridges are clobbered', () => {
    clobberBridges();
    emojiHost();
    EmojiPicker.init();
    EmojiPicker.serverEmojis = [{
        id: 'e2" onmouseover="globalThis.__pwned=1',
        name: TEXT_PAYLOAD,
        url: 'https://example.com/e.png',
        available: true,
    }];
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker._renderTabs();
    EmojiPicker._renderPicker();

    const grid = document.getElementById('emoji-grid');
    assert.ok(grid.querySelector('.emoji-item'), 'the emoji row rendered');
    assert.equal(grid.querySelector('[onmouseover]'), null, 'clobbered bridge cannot break out of the attribute');
    assert.equal(grid.querySelector('img[onerror]'), null, 'no injected image handler');
    assert.equal(grid.querySelectorAll('img').length, 1);
    assert.equal(globalThis.__pwned, undefined);
});

test('sticker pack and sticker fields stay escaped when bridges are clobbered', () => {
    clobberBridges();
    let host = document.getElementById('sticker-picker');
    if (!host) {
        host = document.createElement('div');
        host.id = 'sticker-picker';
        document.body.appendChild(host);
    }
    StickerPicker.init();
    StickerPicker.serverPacks = [{
        id: 'pack" onmouseover="globalThis.__pwned=1',
        name: TEXT_PAYLOAD,
        stickers: [{ id: 's1', name: TEXT_PAYLOAD, url: 'https://example.com/s.png' }],
    }];
    StickerPicker.currentPackId = StickerPicker.serverPacks[0].id;
    StickerPicker._renderTabs();
    StickerPicker._renderPicker();

    const tabs = document.getElementById('sticker-pack-tabs');
    const grid = document.getElementById('sticker-grid');
    assert.equal(tabs.querySelector('[onmouseover]'), null, 'pack id cannot break out of the tab attribute');
    assert.equal(grid.querySelector('[onmouseover]'), null, 'sticker name cannot break out of an attribute');
    assert.equal(grid.querySelector('img[onerror]'), null, 'no injected image handler');
    assert.match(grid.innerHTML, /&lt;img/, 'sticker name is entity-encoded');
    assert.equal(globalThis.__pwned, undefined);
});
