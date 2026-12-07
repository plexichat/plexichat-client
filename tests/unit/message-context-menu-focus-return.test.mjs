// Usability/a11y regression: a message row's actions menu can receive TWO open
// requests for a single keyboard gesture. Browsers dispatch a native
// `contextmenu` event alongside the Shift+F10 / Menu-key `keydown`, and a held
// key auto-repeats. ContextMenu.show() used to re-capture
// `document.activeElement` on the second request -- by then focus had already
// moved into the menu -- so Escape/Tab handed focus back to a hidden menuitem
// instead of the message row. Assertions are scalar (class membership, focus
// identity, role strings) and never deep-diff a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

globalThis.AppState = {
    currentUser: { id: 'me' },
    currentServer: { id: 'srv1' },
    currentChannel: { id: 'ch1' },
    messages: {},
};
window.AppState = globalThis.AppState;
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');
window.ContextMenu = ContextMenu;
document.body.innerHTML =
    '<div id="context-menu" class="context-menu hidden"><div class="context-menu-items"></div></div>';
const menu = document.getElementById('context-menu');
Object.defineProperty(menu, 'offsetWidth', { value: 220, configurable: true });
Object.defineProperty(menu, 'offsetHeight', { value: 120, configurable: true });
ContextMenu.init();

await import('../../src/js/modules/messages/message-actions.js');
await import('../../src/js/messages.js'); // defines window.setupMessageEventHandlers

const MESSAGE = {
    id: 'm1', channel_id: 'ch1', author_id: 'u-1',
    author_username: 'Ada', content: 'hello',
};

function setupMessageRow() {
    ContextMenu.hide();
    const row = document.createElement('div');
    row.className = 'message';
    row.setAttribute('role', 'article');
    row.tabIndex = 0;
    row.innerHTML = '<div class="message-content">hello</div>';
    document.body.appendChild(row);
    window.setupMessageEventHandlers(row, MESSAGE);
    return row;
}

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

function menuitems() {
    return Array.from(document.querySelectorAll('#context-menu .context-menu-item:not(.loading-item)'));
}

test('the native contextmenu event after Shift+F10 keeps focus return to the row', () => {
    const row = setupMessageRow();
    row.focus();

    key(row, { key: 'F10', shiftKey: true });
    const focusEnteredMenu = menu.contains(document.activeElement);

    // Shift+F10 / the Menu key also dispatch a native contextmenu event in
    // real browsers, so show() runs again while focus is already in the menu.
    row.dispatchEvent(new window.MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, clientX: 0, clientY: 0,
    }));

    assert.equal(focusEnteredMenu, true, 'the first open moves focus into the menu');
    assert.equal(menu.classList.contains('hidden'), false, 'the menu stays open');
    assert.equal(menu.getAttribute('role'), 'menu', 'the popup keeps its ARIA role');
    assert.equal(ContextMenu._previouslyFocused === row, true,
        'the second open did not overwrite the invoking row');

    key(document, { key: 'Escape' });

    assert.equal(menu.classList.contains('hidden'), true, 'Escape dismisses the menu');
    assert.equal(document.activeElement === row, true,
        'focus returns to the message row that opened the menu');
});

test('auto-repeated Shift+F10 keeps arrow navigation and focus return intact', () => {
    const row = setupMessageRow();
    row.focus();

    key(row, { key: 'F10', shiftKey: true });
    assert.equal(document.activeElement === menuitems()[0], true,
        'the first menuitem is focused on open');

    key(row, { key: 'F10', shiftKey: true, repeat: true });

    assert.equal(menu.classList.contains('hidden'), false, 'a repeated keydown does not close the menu');
    assert.equal(ContextMenu._previouslyFocused === row, true, 'the opener is still the row');

    key(document, { key: 'ArrowDown' });
    assert.equal(document.activeElement === menuitems()[1], true,
        'arrow keys still move focus between menuitems');

    key(document, { key: 'Escape' });
    assert.equal(document.activeElement === row, true, 'focus returns to the row');
});
