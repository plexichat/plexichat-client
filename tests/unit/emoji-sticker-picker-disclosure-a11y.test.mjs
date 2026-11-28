// Regression: the composer emoji/sticker triggers were plain <button>s with no
// aria-haspopup / aria-expanded, and the popup panels carried no dialog role or
// accessible name, even though show() moves focus into the panel and hide()
// returns it. Screen-reader users could not tell that the button opened a popup
// or whether it was still open. These assertions are scalar/attribute only:
// plain stubs capture setAttribute calls and the markup string. No happy-dom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.window = { CSS: undefined, innerWidth: 1024, innerHeight: 768 };

const attrs = {};
const captured = {};
const elements = {};

function makeElement(id) {
    return {
        setAttribute(name, value) {
            attrs[id] = attrs[id] || {};
            attrs[id][name] = String(value);
        },
        getAttribute(name) { return attrs[id]?.[name] ?? null; },
        set innerHTML(v) { captured[id] = v; },
        get innerHTML() { return captured[id] || ''; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener() {},
        contains() { return false; },
        classList: { add() {}, remove() {}, contains() { return true; } },
        style: {},
    };
}

globalThis.document = {
    getElementById(id) {
        if (!elements[id]) elements[id] = makeElement(id);
        return elements[id];
    },
    createElement() { return makeElement('created'); },
    body: { appendChild() {} },
    addEventListener() {},
    activeElement: null,
};
globalThis.requestAnimationFrame = (fn) => fn();

const { EmojiPicker, StickerPicker } = await import('../../src/js/ui/pickers.js');

function openerStub() {
    const seen = {};
    let focusCount = 0;
    return {
        seen,
        get focusCount() { return focusCount; },
        setAttribute(name, value) { seen[name] = String(value); },
        getAttribute(name) { return seen[name] ?? null; },
        focus() { focusCount += 1; },
        isConnected: true,
    };
}

test('emoji picker panel declares a named dialog role', () => {
    EmojiPicker.element = null;
    EmojiPicker.init();
    const panel = document.getElementById('emoji-picker');
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.getAttribute('aria-label'), 'Emoji picker');
});

test('sticker picker panel declares a named dialog role', () => {
    StickerPicker.element = null;
    StickerPicker.init();
    const panel = document.getElementById('sticker-picker');
    assert.equal(panel.getAttribute('role'), 'dialog');
    assert.equal(panel.getAttribute('aria-label'), 'Sticker picker');
});

test('emoji picker show/hide drives the opener disclosure state and focus return', () => {
    const opener = openerStub();
    document.activeElement = opener;
    EmojiPicker.element = document.getElementById('emoji-picker');
    EmojiPicker.serverEmojis = [];
    EmojiPicker.currentCategory = 'Smileys';

    EmojiPicker.show(100, 400, () => {});
    assert.equal(opener.getAttribute('aria-haspopup'), 'dialog', 'trigger advertises a dialog popup');
    assert.equal(opener.getAttribute('aria-expanded'), 'true', 'trigger announces open');

    EmojiPicker.hide();
    assert.equal(opener.getAttribute('aria-expanded'), 'false', 'trigger announces closed');
    assert.equal(opener.focusCount, 1, 'focus returned to the opener');
    assert.equal(EmojiPicker._returnFocus === null, true, 'opener reference released');
});

test('sticker picker show/hide drives the opener disclosure state and focus return', () => {
    const opener = openerStub();
    document.activeElement = opener;
    StickerPicker.element = document.getElementById('sticker-picker');
    StickerPicker.serverPacks = [];

    StickerPicker.show(100, 400, () => {});
    assert.equal(opener.getAttribute('aria-haspopup'), 'dialog', 'trigger advertises a dialog popup');
    assert.equal(opener.getAttribute('aria-expanded'), 'true', 'trigger announces open');

    StickerPicker.hide();
    assert.equal(opener.getAttribute('aria-expanded'), 'false', 'trigger announces closed');
    assert.equal(opener.focusCount, 1, 'focus returned to the opener');
});

test('composer picker triggers declare their popup relationship in markup', () => {
    const html = readFileSync(fileURLToPath(new URL('../../src/app.html', import.meta.url)), 'utf8');
    const btn = (id) => html.match(new RegExp('<button[^>]*id="' + id + '"[^>]*>'))?.[0] || '';
    const emoji = btn('emoji-trigger-btn');
    const sticker = btn('sticker-trigger-btn');
    assert.match(emoji, /aria-haspopup="dialog"/, 'emoji trigger declares a dialog popup');
    assert.match(emoji, /aria-expanded="false"/, 'emoji trigger starts collapsed');
    assert.match(emoji, /aria-controls="emoji-picker"/, 'emoji trigger points at its panel');
    assert.match(sticker, /aria-haspopup="dialog"/, 'sticker trigger declares a dialog popup');
    assert.match(sticker, /aria-expanded="false"/, 'sticker trigger starts collapsed');
    assert.match(sticker, /aria-controls="sticker-picker"/, 'sticker trigger points at its panel');
});
