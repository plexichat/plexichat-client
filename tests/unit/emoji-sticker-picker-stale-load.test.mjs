// Usability regression: loadServerEmojis() / loadServerStickers() awaited a
// REST response and then painted it into the single shared picker instance
// without checking whether the request was still current. Opening the picker
// in server A and then in server B (or re-opening it before A's slow response
// landed) let the abandoned response arrive last and win: B's picker showed
// A's emojis/stickers. A reset (no server) had the same problem in reverse --
// the old server's list came back after the picker was cleared. Only the
// response for the latest request may paint. Scalar/array assertions on the
// picker's own data; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

/** One controllable promise per API call, in call order. */
function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

const emojiCalls = [];
const stickerCalls = [];
globalThis.PlexiAPI = {
    getServerEmojis(serverId) {
        const d = deferred();
        emojiCalls.push({ serverId, d });
        return d.promise;
    },
    getServerStickers(serverId) {
        const d = deferred();
        stickerCalls.push({ serverId, d });
        return d.promise;
    },
};

const { EmojiPicker, StickerPicker } = await import('../../src/js/ui/pickers.js');

function setupDom() {
    document.body.innerHTML =
        '<div id="emoji-picker" class="hidden">' +
          '<div id="emoji-category-tabs"></div><div id="emoji-grid"></div>' +
        '</div>' +
        '<div id="sticker-picker" class="hidden">' +
          '<div id="sticker-pack-tabs"></div><div id="sticker-grid"></div>' +
        '</div>';
}

const emoji = (id) => ({
    id,
    name: `e${id}`,
    url: `https://cdn.example/${id}.png`,
    available: true,
});
const pack = (id) => ({
    id,
    name: `Pack ${id}`,
    stickers: [{ id: `s${id}`, name: `s${id}`, url: `https://cdn.example/${id}.png` }],
});

function resetEmoji() {
    setupDom();
    EmojiPicker.serverEmojis = [];
    EmojiPicker.currentServerId = null;
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker.loadingServerEmojis = false;
    emojiCalls.length = 0;
}

function resetSticker() {
    setupDom();
    StickerPicker.serverPacks = [];
    StickerPicker.currentServerId = null;
    StickerPicker.currentPackId = null;
    StickerPicker.loadingServerStickers = false;
    stickerCalls.length = 0;
}

test('a superseded emoji response cannot repaint over the newer server', async () => {
    resetEmoji();
    const first = EmojiPicker.loadServerEmojis('srv-a');
    const second = EmojiPicker.loadServerEmojis('srv-b');
    assert.equal(emojiCalls.length, 2, 'both loads issued a request');

    // The newer request completes first; the abandoned one arrives last.
    emojiCalls[1].d.resolve([emoji('b')]);
    await second;
    emojiCalls[0].d.resolve([emoji('a')]);
    await first;

    assert.equal(EmojiPicker.currentServerId, 'srv-b');
    assert.deepEqual(EmojiPicker.serverEmojis.map((e) => e.id), ['b'],
        'the newest server list is kept');
});

test('a superseded emoji response cannot clear the newer load indicator', async () => {
    resetEmoji();
    const first = EmojiPicker.loadServerEmojis('srv-a');
    const second = EmojiPicker.loadServerEmojis('srv-b');

    emojiCalls[0].d.resolve([]);
    await first;
    assert.equal(EmojiPicker.loadingServerEmojis, true,
        'the newer request is still in flight');

    emojiCalls[1].d.resolve([emoji('b')]);
    await second;
    assert.equal(EmojiPicker.loadingServerEmojis, false,
        'the newest request clears the indicator when it settles');
});

test('resetting the picker drops a pending emoji response', async () => {
    resetEmoji();
    const pending = EmojiPicker.loadServerEmojis('srv-a');
    await EmojiPicker.loadServerEmojis(null);

    emojiCalls[0].d.resolve([emoji('a')]);
    await pending;

    assert.equal(EmojiPicker.serverEmojis.length, 0,
        'the old server list does not come back after a reset');
    assert.equal(EmojiPicker.loadingServerEmojis, false);
});

test('a superseded rejection cannot wipe the newer emoji list', async () => {
    resetEmoji();
    const first = EmojiPicker.loadServerEmojis('srv-a');
    const second = EmojiPicker.loadServerEmojis('srv-b');

    emojiCalls[1].d.resolve([emoji('b')]);
    await second;
    emojiCalls[0].d.reject(new Error('network down'));
    await first;

    assert.deepEqual(EmojiPicker.serverEmojis.map((e) => e.id), ['b'],
        'the newer list survives the abandoned failure');
});

test('a superseded sticker response cannot repaint over the newer server', async () => {
    resetSticker();
    const first = StickerPicker.loadServerStickers('srv-a');
    const second = StickerPicker.loadServerStickers('srv-b');

    stickerCalls[1].d.resolve([pack('b')]);
    await second;
    stickerCalls[0].d.resolve([pack('a')]);
    await first;

    assert.equal(StickerPicker.currentServerId, 'srv-b');
    assert.deepEqual(StickerPicker.serverPacks.map((p) => p.id), ['b'],
        'the newest server pack list is kept');
    assert.equal(StickerPicker.currentPackId, 'b',
        'the active pack follows the newest list');
});

test('resetting the sticker picker drops a pending response', async () => {
    resetSticker();
    const pending = StickerPicker.loadServerStickers('srv-a');
    await StickerPicker.loadServerStickers(null);

    stickerCalls[0].d.resolve([pack('a')]);
    await pending;

    assert.equal(StickerPicker.serverPacks.length, 0,
        'the old pack list does not come back after a reset');
    assert.equal(StickerPicker.loadingServerStickers, false);
});
