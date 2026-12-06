// The legacy execCommand copy fallback (used on non-secure origins, where the
// async Clipboard API is unavailable or rejects) briefly focuses a hidden
// textarea. Removing it then dropped focus to <body>, so a keyboard user lost
// their place in the menu or button that invoked the copy. A throwing
// execCommand was worse: removal was skipped entirely and the invisible field
// stayed focused, swallowing the next keystrokes. Assertions are scalar
// (focus identity, node counts) and never deep-diff a happy-dom DOM object.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
Object.defineProperty(globalThis, 'navigator', {
    value: {},
    writable: true,
    configurable: true,
});
win.showToast = () => {};

const { copyToClipboard } = await import('../../src/js/ui/clipboard.js');

// happy-dom's select() does not move focus the way every real browser does,
// so model the browser behavior this regression is about.
const textareaProto = win.HTMLTextAreaElement.prototype;
const nativeSelect = textareaProto.select;
textareaProto.select = function select() {
    this.focus();
    return nativeSelect.call(this);
};

function focusedButton() {
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    return button;
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

test('the legacy copy fallback gives focus back to the invoking control', async () => {
    document.execCommand = () => true;
    const button = focusedButton();

    assert.equal(await copyToClipboard('text', 'Copied'), true);
    assert.equal(document.activeElement === button, true,
        'focus returns to the opener after the temporary textarea is removed');
});

test('a throwing execCommand leaves no hidden textarea and restores focus', async () => {
    document.execCommand = () => { throw new Error('blocked'); };
    const button = focusedButton();

    assert.equal(await copyToClipboard('text', 'Copied'), false);
    assert.equal(document.querySelectorAll('textarea').length, 0,
        'the temporary field is removed even when execCommand throws');
    assert.equal(document.activeElement === button, true,
        'focus is not stranded on the removed field');
});
