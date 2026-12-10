/**
 * Lazy emoji / sticker picker adapters for the chat shell.
 *
 * ui/index.js used to re-export and import ./pickers.js statically. That put
 * the whole picker graph -- the large static Unicode emoji tables, the sticker
 * pack renderer and both dialogs -- on every chat load, although the picker is
 * a rarely-opened view: it is mounted only when the composer emoji/sticker
 * button, a message reaction or a settings emoji field is clicked.
 *
 * The globals below are published synchronously so bootstrap, deep links and
 * every legacy call site keep working; the chunk is fetched on the first real
 * open and the promise is cached. Gateway emoji/sticker updates are buffered
 * on the adapters so message-parser can still resolve custom emoji in chat
 * history without pulling a chunk, then replayed into the real singleton once
 * it has loaded.
 */

let pending = null;
let ready = null;
let bufferedEmojis = null;
let bufferedStickers = null;

function loadPickers() {
    if (!pending) {
        pending = import('./pickers.js')
            .then((module) => {
                ready = module;
                if (bufferedEmojis) {
                    module.EmojiPicker.currentServerId = bufferedEmojis.serverId;
                    module.EmojiPicker.updateServerEmojis(bufferedEmojis.serverId, bufferedEmojis.emojis);
                    bufferedEmojis = null;
                }
                if (bufferedStickers) {
                    module.StickerPicker.currentServerId = bufferedStickers.serverId;
                    bufferedStickers = null;
                }
                return module;
            })
            .catch((error) => {
                pending = null; // retry after a transient chunk-load failure
                throw error;
            });
    }
    return pending;
}

// State read synchronously by legacy callers (message-parser reads
// window.EmojiPicker.serverEmojis). Before the chunk loads it lives on the
// adapter; afterwards every read/write goes straight to the real singleton.
const emojiState = {
    element: null,
    callback: null,
    serverEmojis: [],
    currentServerId: null,
    currentCategory: 'Smileys',
    loadingServerEmojis: false,
};

const stickerState = {
    element: null,
    callback: null,
    serverPacks: [],
    currentServerId: null,
    currentPackId: null,
    loadingServerStickers: false,
};

function mirrorState(adapter, realName, state, key) {
    Object.defineProperty(adapter, key, {
        configurable: true,
        enumerable: true,
        get() {
            return ready ? ready[realName][key] : state[key];
        },
        set(value) {
            if (ready) ready[realName][key] = value;
            else state[key] = value;
        },
    });
}

const EmojiPicker = {};
for (const key of Object.keys(emojiState)) mirrorState(EmojiPicker, 'EmojiPicker', emojiState, key);

// Bootstrap calls init() eagerly; the real picker self-initialises in show(),
// so there is nothing to install until the view is actually opened.
EmojiPicker.init = () => {};
// Generation guards for a show() still waiting on the lazy chunk: hide()
// before the import resolves must suppress that pending show, otherwise
// the picker opens over whatever replaced the opening context (Welcome
// after the open channel is deleted, the next account's UI after a
// same-tab switch). A show() issued after the hide gets a fresh
// generation and still opens.
let emojiShowGeneration = 0;
EmojiPicker.show = (...args) => {
    const generation = ++emojiShowGeneration;
    return loadPickers().then((m) => {
        if (generation !== emojiShowGeneration) return undefined;
        return m.EmojiPicker.show(...args);
    });
};
EmojiPicker.hide = () => {
    emojiShowGeneration += 1;
    return ready ? ready.EmojiPicker.hide() : undefined;
};
EmojiPicker.loadServerEmojis = (...args) => loadPickers().then((m) => m.EmojiPicker.loadServerEmojis(...args));
EmojiPicker.updateServerEmojis = (serverId, emojis = []) => {
    bufferedEmojis = { serverId, emojis };
    if (String(emojiState.currentServerId) === String(serverId)) {
        emojiState.serverEmojis = Array.isArray(emojis)
            ? emojis.filter((e) => e && e.available && e.url)
            : [];
    }
    if (!ready) return undefined;
    return ready.EmojiPicker.updateServerEmojis(serverId, emojis);
};

const StickerPicker = {};
for (const key of Object.keys(stickerState)) mirrorState(StickerPicker, 'StickerPicker', stickerState, key);

StickerPicker.init = () => {};
// Same pending-show generation guard as EmojiPicker above.
let stickerShowGeneration = 0;
StickerPicker.show = (...args) => {
    const generation = ++stickerShowGeneration;
    return loadPickers().then((m) => {
        if (generation !== stickerShowGeneration) return undefined;
        return m.StickerPicker.show(...args);
    });
};
StickerPicker.hide = () => {
    stickerShowGeneration += 1;
    return ready ? ready.StickerPicker.hide() : undefined;
};
StickerPicker.loadServerStickers = (serverId, ...rest) => {
    stickerState.currentServerId = serverId;
    bufferedStickers = { serverId };
    return loadPickers().then((m) => m.StickerPicker.loadServerStickers(serverId, ...rest));
};

export { EmojiPicker, StickerPicker, loadPickers };
