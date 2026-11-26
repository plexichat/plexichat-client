// Usability/a11y regression: every message row is a keyboard tab stop
// (role="article", tabindex="0" from the renderer), but its actions menu
// (Reply / React / Copy / Pin / Edit / Delete / Report ...) was wired to
// `contextmenu` only. Keyboard and screen-reader users had no Shift+F10 /
// ContextMenu-key path to those actions. Assertions are scalar (attribute
// strings, class membership, identity checks) so the test never deep-diffs a
// happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.AppState = {
    currentUser: { id: 'me' },
    currentServer: { id: 'srv1' },
    currentChannel: { id: 'ch1' },
    messages: {},
};
window.AppState = globalThis.AppState;

// messages.js is a legacy global bridge: it bails out at import unless these
// three modules are already on `window`. The actions-menu wiring lives in the
// same IIFE, so stub the collaborators (all references are inside closures).
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');
window.ContextMenu = ContextMenu;
document.body.innerHTML =
    '<div id="context-menu" class="context-menu hidden"><div class="context-menu-items"></div></div>';
ContextMenu.init();

await import('../../src/js/modules/messages/message-actions.js'); // defines window.showMessageContextMenu
await import('../../src/js/messages.js'); // defines window.setupMessageEventHandlers

const MESSAGE = {
    id: 'm1', channel_id: 'ch1', author_id: 'u-1',
    author_username: 'Ada', content: 'hello',
};

function setupMessageRow() {
    ContextMenu.hide();
    const row = document.createElement('div');
    // Mirrors src/js/modules/messages/message-renderer.js: message rows are
    // real tab stops. The fix must keep them focusable and mark the popup.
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

test('a message row exposes a popup and opens its actions menu from the ContextMenu key', () => {
    const row = setupMessageRow();
    assert.equal(row.getAttribute('tabindex'), '0', 'the row is a keyboard tab stop');
    assert.equal(row.getAttribute('aria-haspopup'), 'menu',
        'the row advertises that it opens a menu');

    row.focus();
    assert.equal(document.activeElement === row, true, 'the row can take focus');

    key(row, { key: 'ContextMenu' });

    const menu = document.getElementById('context-menu');
    assert.equal(menu.classList.contains('hidden'), false,
        'ContextMenu key opens the message actions menu');
    assert.equal(menu.querySelector('[role="menuitem"]') !== null, true,
        'the opened menu exposes actionable items');
    assert.equal(document.activeElement?.getAttribute('role'), 'menuitem',
        'focus moves into the menu when it opens');

    key(document, { key: 'Escape' });
    assert.equal(menu.classList.contains('hidden'), true, 'Escape closes the menu');
    assert.equal(document.activeElement === row, true,
        'focus returns to the message row that opened the menu');
});

test('Shift+F10 on a message row also opens the actions menu', () => {
    const row = setupMessageRow();
    row.focus();

    key(row, { key: 'F10', shiftKey: true });

    assert.equal(document.getElementById('context-menu').classList.contains('hidden'), false,
        'Shift+F10 opens the message actions menu');
});
