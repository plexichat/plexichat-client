// Regression: the composer emoji/sticker pickers are the remaining
// trigger-toggled popovers in the app chrome with the same open/close shape
// as the notifications dropdown and the user-tools menu, but they never
// registered with the shared history-dismiss guard (ui/history-dismiss.js).
// With a picker open, browser/Android Back therefore replayed the channel
// entry underneath it instead of closing the picker. Every reveal now arms
// the guard (show() registers; Back runs hide(), which restores focus to
// the opener like Escape) and every close path unregisters through hide():
// Escape, selection, outside click and the channel-switch cleanup, which
// already funnels through hide().
//
// Exercised against happy-dom's real history stack (pushState/back fire
// popstate); scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 30); });

const window = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};

document.body.innerHTML =
    '<button id="emoji-trigger-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="emoji-picker">Emoji</button>' +
    '<button id="sticker-trigger-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="sticker-picker">Stickers</button>' +
    '<div id="emoji-picker" class="emoji-picker hidden"></div>' +
    '<div id="sticker-picker" class="sticker-picker hidden"></div>' +
    '<div id="outside">Outside</div>';

// Mirror the shell popstate listener (app/listeners-shell.js): ask the
// shared guard first, and record which side of the guard each pop fell on.
let handledPops = 0;
let replayedPops = 0;
window.addEventListener('popstate', (e) => {
    if (handleHistoryPop(e)) handledPops += 1;
    else replayedPops += 1;
});

const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const { EmojiPicker, StickerPicker } = await import('../../src/js/ui/pickers.js');
EmojiPicker.init();
StickerPicker.init();

const emojiTrigger = () => document.getElementById('emoji-trigger-btn');
const stickerTrigger = () => document.getElementById('sticker-trigger-btn');
const emojiPanel = () => document.getElementById('emoji-picker');
const stickerPanel = () => document.getElementById('sticker-picker');

function openEmoji() {
    emojiTrigger().focus();
    EmojiPicker.show(10, 400, () => {});
}

function openSticker() {
    stickerTrigger().focus();
    StickerPicker.show(10, 400, () => {});
}

test('Back closes the emoji picker instead of navigating underneath it', async () => {
    openEmoji();
    assert.equal(emojiPanel().classList.contains('hidden'), false, 'emoji picker open after show');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the picker pushes one marker history entry');
    assert.equal(emojiTrigger().getAttribute('aria-expanded'), 'true', 'trigger reports expanded while open');

    window.history.back();
    await tick();

    assert.equal(emojiPanel().classList.contains('hidden'), true, 'Back closed the emoji picker');
    assert.equal(emojiTrigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Back close');
    assert.equal(document.activeElement === emojiTrigger(), true, 'Back restored focus to the opener');
    assert.equal(handledPops, 1, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 0, 'no navigation replayed underneath the picker');
});

test('Escape close unregisters and its marker cleanup pop replays nothing', async () => {
    openEmoji();
    assert.equal(emojiPanel().classList.contains('hidden'), false, 'emoji picker reopened');

    emojiPanel().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(emojiPanel().classList.contains('hidden'), true, 'Escape closes the picker');
    assert.equal(emojiTrigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Escape');
    await tick();
    assert.equal(handledPops, 2, 'the marker cleanup pop after Escape was consumed by the guard');
    assert.equal(replayedPops, 0, 'the cleanup pop did not replay navigation');

    // Guard spent: an ordinary Back now falls through to navigation again.
    window.history.pushState({ channel: 'chan-back' }, '', '?channel=chan-back');
    window.history.back();
    await tick();
    assert.equal(replayedPops, 1, 'ordinary Back (picker closed) still replays navigation');
    assert.equal(emojiPanel().classList.contains('hidden'), true, 'picker stays closed');
});

test('Back closes the sticker picker and outside click unregisters it', async () => {
    openSticker();
    assert.equal(stickerPanel().classList.contains('hidden'), false, 'sticker picker open after show');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the sticker picker pushes one marker history entry');
    assert.equal(stickerTrigger().getAttribute('aria-expanded'), 'true', 'trigger reports expanded while open');

    window.history.back();
    await tick();

    assert.equal(stickerPanel().classList.contains('hidden'), true, 'Back closed the sticker picker');
    assert.equal(stickerTrigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Back close');
    assert.equal(document.activeElement === stickerTrigger(), true, 'Back restored focus to the opener');
    assert.equal(handledPops, 3, 'the Back pop was consumed by the history guard');
    assert.equal(replayedPops, 1, 'no navigation replayed underneath the sticker picker');

    openSticker();
    assert.equal(stickerPanel().classList.contains('hidden'), false, 'sticker picker reopened');
    document.getElementById('outside').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(stickerPanel().classList.contains('hidden'), true, 'outside click closes the sticker picker');
    await tick();
    assert.equal(handledPops, 4, 'the marker cleanup pop after outside click was consumed by the guard');
    assert.equal(replayedPops, 1, 'no navigation replayed on the UI close');
});
