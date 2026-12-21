// Focus regression: the emoji/sticker pickers handed focus back to their
// trigger unconditionally on every close path. That is right for Escape, but
// two dismissals move focus deliberately:
//   - an outside click focuses the pressed control on mousedown, before the
//     document capture listener closes the picker, and
//   - a selection callback can move focus itself (the composer emoji callback
//     focuses the message input after inserting the emoji).
// hide() then yanked focus back to the trigger, so the control the user had
// just chosen became unusable (typing after picking an emoji went nowhere).
// Restore only while the picker still owns focus, exactly like
// ContextMenu.hide(); Escape forces the return even after Tab left the panel.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};

document.body.innerHTML =
    '<button id="emoji-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="emoji-picker">Emoji</button>' +
    '<button id="sticker-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="sticker-picker">Sticker</button>' +
    '<input id="composer">' +
    '<button id="outside">Outside</button>' +
    '<div id="blank">Blank area</div>' +
    '<div id="emoji-picker" class="emoji-picker hidden"></div>' +
    '<div id="sticker-picker" class="emoji-picker hidden"></div>';

const { EmojiPicker, StickerPicker } = await import('../../src/js/ui/pickers.js');
EmojiPicker.init();
StickerPicker.init();

const emojiTrigger = () => document.getElementById('emoji-trigger');
const stickerTrigger = () => document.getElementById('sticker-trigger');
const composer = () => document.getElementById('composer');
const outside = () => document.getElementById('outside');
const emojiPanel = () => document.getElementById('emoji-picker');
const stickerPanel = () => document.getElementById('sticker-picker');

function openEmoji(callback = () => {}) {
    emojiTrigger().focus();
    EmojiPicker.show(10, 400, callback);
}

function openSticker(callback = () => {}) {
    stickerTrigger().focus();
    StickerPicker.show(10, 400, callback);
    // show() without a server resets the packs; mount one sticker so the grid
    // has a real item to activate.
    StickerPicker.serverPacks = [{
        id: 'pack-1',
        name: 'Pack',
        stickers: [{ id: 'sticker-1', name: 'Sticker', url: 'https://cdn.example/sticker.png' }],
    }];
    StickerPicker.currentPackId = 'pack-1';
    StickerPicker._render();
}

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

function escapeOn(el) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

test('emoji selection keeps focus where the callback put it', () => {
    openEmoji(() => { composer().focus(); });
    click(document.querySelector('#emoji-grid .emoji-item'));

    assert.equal(emojiPanel().classList.contains('hidden'), true, 'picker closed after selection');
    assert.equal(document.activeElement === composer(), true,
        'focus stays on the composer the callback focused, not yanked to the trigger');
    assert.equal(emojiTrigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed');
});

test('sticker selection returns focus to the trigger when the callback leaves focus in the picker', () => {
    openSticker();
    const item = document.querySelector('#sticker-grid .sticker-item');
    item.focus();
    click(item);

    assert.equal(stickerPanel().classList.contains('hidden'), true, 'picker closed after selection');
    assert.equal(document.activeElement === stickerTrigger(), true,
        'focus is not stranded on the hidden sticker item');
});

test('outside click keeps focus on the pressed control', () => {
    openEmoji();
    outside().focus();
    click(outside());

    assert.equal(emojiPanel().classList.contains('hidden'), true, 'outside click closes the picker');
    assert.equal(document.activeElement === outside(), true,
        'the clicked control keeps focus instead of being overridden by the trigger');
    assert.equal(emojiTrigger().getAttribute('aria-expanded'), 'false', 'trigger still reports collapsed');
});

test('outside click on a non-focusable area hands focus back to the trigger', () => {
    openEmoji();
    // A click on plain content leaves activeElement on <body>.
    document.activeElement?.blur?.();
    assert.equal(document.activeElement === document.body, true, 'focus parked on body');
    click(document.getElementById('blank'));

    assert.equal(emojiPanel().classList.contains('hidden'), true, 'outside click closes the picker');
    assert.equal(document.activeElement === emojiTrigger(), true,
        'a body-focused dismissal restores the trigger instead of leaving focus on body');
});

test('Escape inside the picker restores the trigger', () => {
    openSticker();
    escapeOn(document.querySelector('#sticker-picker .emoji-tab'));

    assert.equal(stickerPanel().classList.contains('hidden'), true, 'Escape closes the picker');
    assert.equal(document.activeElement === stickerTrigger(), true, 'focus returns to the trigger');
});

test('Escape after Tab still restores the trigger (forced return)', () => {
    openEmoji();
    outside().focus();
    escapeOn(outside());

    assert.equal(emojiPanel().classList.contains('hidden'), true, 'document-level Escape closes it');
    assert.equal(document.activeElement === emojiTrigger(), true,
        'Escape hands focus back even when focus had left the panel');
});
