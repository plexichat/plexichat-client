// Regression: the emoji/sticker pickers rendered their category/pack tabs as
// bare, icon-only <div>s. They carried no ARIA tab semantics (role=tablist /
// role=tab / aria-selected) and no accessible name, so a screen-reader user
// could neither identify nor operate them. These assertions are deliberately
// scalar/boolean: they inspect the captured HTML string and the tab
// container's setAttribute calls, with no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal window/document stubs (the import chain touches window at module
// scope). No happy-dom: we only capture innerHTML strings and setAttribute calls.
globalThis.window = { CSS: undefined };
const captured = {};
const attrs = {};
globalThis.document = {
    getElementById(id) {
        return {
            set innerHTML(v) { captured[id] = v; },
            get innerHTML() { return captured[id] || ''; },
            setAttribute(name, value) {
                attrs[id] = attrs[id] || {};
                attrs[id][name] = value;
            },
        };
    },
};

const { EmojiPicker, StickerPicker, clearPickerHtmlCache } =
    await import('../../src/js/ui/pickers.js');

function emojiTabs() {
    clearPickerHtmlCache();
    EmojiPicker.serverEmojis = [];
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker._renderTabs();
    return { html: captured['emoji-category-tabs'], role: attrs['emoji-category-tabs']?.role };
}

function stickerTabs() {
    StickerPicker.loadingServerStickers = false;
    StickerPicker.serverPacks = [
        { id: 'p1', name: 'Unicode faces', stickers: [] },
        { id: 'p2', name: 'Animals', stickers: [] },
    ];
    StickerPicker.currentPackId = 'p1';
    StickerPicker._renderTabs();
    return { html: captured['sticker-pack-tabs'], role: attrs['sticker-pack-tabs']?.role };
}

test('emoji category tabs expose an ARIA tablist with named, selected tabs', () => {
    const { html, role } = emojiTabs();
    assert.equal(role === 'tablist', true, 'tab container has role=tablist');
    assert.equal(html.includes('role="tab"'), true, 'tabs have role=tab');
    assert.equal(html.includes('aria-selected="true"'), true, 'active tab is aria-selected=true');
    assert.equal(html.includes('aria-selected="false"'), true, 'inactive tabs are aria-selected=false');
    assert.equal(html.includes('aria-label="Smileys"'), true, 'icon-only tabs carry an accessible name');
});

test('sticker pack tabs expose an ARIA tablist with named, selected tabs', () => {
    const { html, role } = stickerTabs();
    assert.equal(role === 'tablist', true, 'tab container has role=tablist');
    assert.equal(html.includes('role="tab"'), true, 'pack tabs have role=tab');
    assert.equal(html.includes('aria-selected="true"'), true, 'active pack is aria-selected=true');
    assert.equal(html.includes('aria-selected="false"'), true, 'inactive packs are aria-selected=false');
    assert.equal(html.includes('aria-label="Unicode faces"'), true, 'pack tabs carry a name from the pack name');
});
