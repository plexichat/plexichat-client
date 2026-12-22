// Regression: the composer emoji callback appended the picked emoji to the
// textarea (`input.value += emoji`), ignoring the caret and any selection.
// Picking an emoji with the caret in the middle of a message moved it to the
// end (and a selected word was never replaced). It also wrote the value
// without emitting `input`, so the autosize, counter and draft listeners kept
// describing the old text. The picker inserts at the live selection exactly
// once per activation.
//
// Drives the real EmojiPicker + the real setupShellListeners() wiring in
// happy-dom; scalar/attribute assertions only.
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
globalThis.AppState = { currentServer: null, currentChannel: null };
globalThis.PlexiAPI = {};

const tick = () => new Promise((resolve) => { setTimeout(resolve, 30); });

document.body.innerHTML =
    '<textarea id="message-input"></textarea>' +
    '<button id="emoji-trigger-btn" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="emoji-picker"><i class="ph ph-smiley"></i></button>' +
    '<div id="emoji-picker" class="emoji-picker hidden"></div>';

const { EmojiPicker } = await import('../../src/js/ui/pickers.js');
globalThis.EmojiPicker = EmojiPicker;
EmojiPicker.init();

const { setupShellListeners } = await import('../../src/js/app/listeners-shell.js');
setupShellListeners();

const input = () => document.getElementById('message-input');
const panel = () => document.getElementById('emoji-picker');
const trigger = () => document.getElementById('emoji-trigger-btn');

/** Open the picker through the composer trigger and return the first item. */
function openPicker() {
    trigger().focus();
    trigger().dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(panel().classList.contains('hidden'), false, 'picker opened');
    assert.equal(document.activeElement?.classList.contains('emoji-tab'), true,
        'opening moved focus into the picker');
    const item = document.querySelector('#emoji-grid .emoji-item');
    assert.ok(item, 'grid rendered an emoji item');
    return item;
}

/** Focus an item and activate it with Enter, like a keyboard user. */
function pressEnterOn(item) {
    item.focus();
    item.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
    }));
}

test('picking an emoji inserts at the caret exactly once', async () => {
    const item = openPicker();
    const emoji = item.dataset.emoji;
    const field = input();
    field.value = 'hello world';
    field.focus();
    field.setSelectionRange(5, 5);

    pressEnterOn(item);

    assert.equal(panel().classList.contains('hidden'), true, 'picker closed after selection');
    assert.equal(field.value, `hello${emoji} world`,
        'the emoji landed at the caret, not at the end of the message');
    assert.equal(field.value.split(emoji).length - 1, 1, 'the emoji was inserted exactly once');
    // (happy-dom's setRangeText() ignores the 'end' selection mode, so the
    // caret position itself is not asserted here; the value above proves the
    // insertion happened at the live caret.)
    assert.equal(document.activeElement === field, true, 'focus stays in the composer');
    await tick();
});

test('picking an emoji replaces the selected text and announces input', async () => {
    const item = openPicker();
    const emoji = item.dataset.emoji;
    const field = input();
    field.value = 'hello world';
    field.focus();
    field.setSelectionRange(6, 11);
    let inputEvents = 0;
    field.addEventListener('input', () => { inputEvents += 1; });

    pressEnterOn(item);

    assert.equal(field.value, `hello ${emoji}`, 'the selected word was replaced by the emoji');
    assert.equal(inputEvents, 1, 'one input event reports the programmatic edit');
    await tick();
});
