// Regression: the sticker picker is a non-modal popover like its emoji
// sibling. Tab can move focus out of the panel into the rest of the page, and
// the panel's own keydown listener then never sees Escape - the open picker
// had no keyboard dismissal left. A document-level fallback now closes it
// (restoring focus to its trigger) only while it is open, and yields to a
// modal dialog on top.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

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
    '<button id="sticker-trigger-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="sticker-picker">Stickers</button>' +
    '<button id="outside">Outside</button>' +
    '<div id="sticker-picker" class="emoji-picker hidden"></div>';

const { StickerPicker } = await import('../../src/js/ui/pickers.js');
StickerPicker.init();

const trigger = () => document.getElementById('sticker-trigger-btn');
const outside = () => document.getElementById('outside');
const panel = () => document.getElementById('sticker-picker');
const isHidden = () => panel().classList.contains('hidden');

function escapeOn(target) {
    const event = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function openPicker() {
    trigger().focus();
    StickerPicker.show(10, 400, () => {});
}

test('Escape closes the open sticker picker after Tab moved focus outside it', async () => {
    openPicker();
    assert.equal(isHidden(), false, 'picker open after show');

    outside().focus();
    assert.equal(document.activeElement === outside(), true, 'focus left the panel');

    const event = escapeOn(outside());

    assert.equal(event.defaultPrevented, true, 'Escape was consumed while the picker was open');
    assert.equal(isHidden(), true, 'Escape from outside the panel closed the picker');
    assert.equal(document.activeElement === trigger(), true, 'focus was restored to the trigger');
    assert.equal(trigger().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed');
    await tick();
});

test('Escape outside the panel is left alone while the sticker picker is closed', () => {
    assert.equal(isHidden(), true, 'picker starts closed');

    outside().focus();
    const event = escapeOn(outside());

    assert.equal(event.defaultPrevented, false, 'a closed picker does not consume Escape');
    assert.equal(isHidden(), true, 'picker stays closed');
    assert.equal(document.activeElement === outside(), true, 'focus was not stolen');
});

test('Escape still closes the sticker picker from inside the panel', async () => {
    openPicker();
    assert.equal(isHidden(), false, 'picker reopened');

    escapeOn(panel());

    assert.equal(isHidden(), true, 'inside Escape closed the picker');
    assert.equal(document.activeElement === trigger(), true, 'focus was restored to the trigger');
    await tick();
});

test('a modal on top keeps Escape while the sticker picker is open', async () => {
    openPicker();
    const modal = document.createElement('div');
    modal.className = 'modal';
    document.body.appendChild(modal);
    outside().focus();

    escapeOn(outside());
    assert.equal(isHidden(), false, 'the picker stays open under the modal');
    assert.equal(modal.isConnected, true, 'the modal still owns the context');

    modal.remove();
    escapeOn(outside());
    assert.equal(isHidden(), true, 'Escape closes the picker once the modal is gone');
    assert.equal(document.activeElement === trigger(), true, 'focus was restored to the trigger');
    await tick();
});
