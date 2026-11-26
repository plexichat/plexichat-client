// Emoji/sticker metadata is server-controlled: it arrives from REST and from
// the GUILD_EMOJIS_UPDATE / GUILD_STICKERS_UPDATE gateway events, neither of
// which is a trusted bound. Before the fix, every server-fed list was mapped
// straight into an innerHTML string with no ceiling, so one oversized response
// (or gateway frame) could freeze the UI / exhaust memory on every render.
// These tests pin the hard PICKER_MAX_ITEMS cap at both ingestion and render,
// and guard against the cap being vacuous (it really truncates big lists while
// leaving legitimate small ones intact).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.PlexiAPI = {
    warmCache() {},
    getServerEmojis: async () => [],
    getServerStickers: async () => [],
};

const {
    PICKER_MAX_ITEMS,
    capPickerItems,
    clearPickerHtmlCache,
    EmojiPicker,
    StickerPicker,
} = await import('../../src/js/ui/pickers.js');

function setupDom() {
    document.body.innerHTML =
        '<div id="emoji-picker" class="hidden">' +
          '<div id="emoji-category-tabs"></div><div id="emoji-grid"></div>' +
        '</div>' +
        '<div id="sticker-picker" class="hidden">' +
          '<div id="sticker-pack-tabs"></div><div id="sticker-grid"></div>' +
        '</div>';
}

function makeEmojis(n) {
    return Array.from({ length: n }, (_, i) => ({
        id: String(i),
        name: `e${i}`,
        url: `https://cdn.example/e${i}.png`,
        available: true,
    }));
}

test('capPickerItems enforces a hard ceiling without vacuity', () => {
    const big = Array.from({ length: PICKER_MAX_ITEMS + 37 }, (_, i) => i);
    assert.equal(big.length > PICKER_MAX_ITEMS, true, 'input really exceeds the cap');
    assert.equal(capPickerItems(big).length, PICKER_MAX_ITEMS, 'capped to the ceiling');
    assert.equal(capPickerItems(big)[PICKER_MAX_ITEMS - 1], PICKER_MAX_ITEMS - 1,
        'the first PICKER_MAX_ITEMS entries are kept in order');
    assert.equal(capPickerItems([1, 2, 3]).length, 3, 'small valid list untouched');
    assert.equal(capPickerItems(null).length, 0, 'non-array input yields an empty list');
});

test('GUILD_EMOJIS_UPDATE gateway data cannot mount an unbounded emoji grid', () => {
    clearPickerHtmlCache();
    setupDom();
    EmojiPicker.currentServerId = 'guild-1';
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker.loadingServerEmojis = false;

    const huge = makeEmojis(PICKER_MAX_ITEMS + 100);
    EmojiPicker.updateServerEmojis('guild-1', huge);

    assert.equal(EmojiPicker.serverEmojis.length, PICKER_MAX_ITEMS,
        'gateway list is capped at ingestion');
    const grid = document.getElementById('emoji-grid');
    assert.equal(grid.querySelectorAll('.emoji-item').length <= PICKER_MAX_ITEMS, true,
        'rendered emoji rows never exceed the cap');
});

test('emoji render caps the list even when the array is assigned directly', () => {
    clearPickerHtmlCache();
    setupDom();
    EmojiPicker.currentServerId = null;
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker.loadingServerEmojis = false;
    EmojiPicker.serverEmojis = makeEmojis(PICKER_MAX_ITEMS + 25);

    EmojiPicker._renderPicker();

    const grid = document.getElementById('emoji-grid');
    assert.equal(grid.querySelectorAll('.emoji-item').length, PICKER_MAX_ITEMS,
        'render choke point caps rows regardless of how data arrived');
});

test('a legitimate small server list still renders in full', () => {
    clearPickerHtmlCache();
    setupDom();
    EmojiPicker.currentServerId = null;
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker.loadingServerEmojis = false;
    EmojiPicker.serverEmojis = makeEmojis(7);

    EmojiPicker._renderPicker();

    assert.equal(document.getElementById('emoji-grid').querySelectorAll('.emoji-item').length, 7,
        'the cap does not truncate ordinary lists');
});

test('sticker picker caps server packs and per-pack stickers', async () => {
    clearPickerHtmlCache();
    setupDom();
    const hugePacks = Array.from({ length: PICKER_MAX_ITEMS + 20 }, (_, i) => ({
        id: `p${i}`,
        name: `Pack ${i}`,
        stickers: [{ id: 's0', name: 's', url: 'https://cdn.example/s.png' }],
    }));
    globalThis.PlexiAPI.getServerStickers = async () => hugePacks;
    StickerPicker.currentServerId = null;
    StickerPicker.currentPackId = null;
    StickerPicker.loadingServerStickers = false;

    await StickerPicker.loadServerStickers('guild-2');

    assert.equal(StickerPicker.serverPacks.length, PICKER_MAX_ITEMS,
        'server pack list is capped at ingestion');
    assert.equal(document.getElementById('sticker-pack-tabs').querySelectorAll('.emoji-tab').length
        <= PICKER_MAX_ITEMS, true, 'rendered pack tabs never exceed the cap');

    const stickers = makeEmojis(PICKER_MAX_ITEMS + 15)
        .map((e, i) => ({ id: `s${i}`, name: `s${i}`, url: e.url }));
    StickerPicker.serverPacks = [{ id: 'p0', name: 'Huge', stickers }];
    StickerPicker.currentPackId = 'p0';
    StickerPicker._renderPicker();

    assert.equal(document.getElementById('sticker-grid').querySelectorAll('.sticker-item').length,
        PICKER_MAX_ITEMS, 'sticker rows are capped at render');
});
