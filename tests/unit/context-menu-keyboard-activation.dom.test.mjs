// Usability/a11y regression: the shared context menu that message rows (and
// member/channel/server rows) open exposed role=menu / role=menuitem and arrow
// navigation, but its rows are <div>s. Div-based menuitems do NOT synthesize a
// click from Enter or Space, so a keyboard user could rove onto an action and
// then had no way to activate it without a mouse. Assertions stay scalar
// (attribute strings, booleans, identity) and never deep-diff happy-dom objects.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });

const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');

function mount() {
    document.body.innerHTML = `
        <button id="opener">Open</button>
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const menu = document.getElementById('context-menu');
    Object.defineProperty(menu, 'offsetWidth', { value: 220, configurable: true });
    Object.defineProperty(menu, 'offsetHeight', { value: 120, configurable: true });
    ContextMenu.element = menu;
    ContextMenu._isOpen = false;
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    ContextMenu._cachedFirstChild = null;
    ContextMenu._cachedChildCount = -1;
    document.getElementById('opener').focus();
    return menu;
}

// The singleton registers its keydown listener in init(), which needs the menu
// mounted first. The document-level listener survives body remounts below.
mount();
ContextMenu.init();

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

function menuItems() {
    return Array.from(document.querySelectorAll('#context-menu .context-menu-item:not(.loading-item)'));
}

test('the popup exposes menu/menuitem roles and focuses the first item', () => {
    const menu = mount();
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler() {} },
        { separator: true },
        { label: 'Copy Text', action: 'copy', handler() {} },
    ]);

    assert.equal(menu.getAttribute('role'), 'menu', 'the popup announces itself as a menu');
    assert.equal(menu.querySelector('.context-menu-items').getAttribute('role'), 'none',
        'the presentational wrapper does not add a semantic layer');
    assert.equal(document.querySelectorAll('#context-menu [role="menuitem"]').length, 2,
        'each actionable row is a menuitem');
    assert.equal(menu.querySelector('[role="separator"]') !== null, true,
        'the separator is announced');
    assert.equal(document.activeElement === menuItems()[0], true,
        'focus lands on the first menuitem when the menu opens');

    ContextMenu.hide();
});

test('arrow keys rove and Enter activates the focused menuitem', () => {
    mount();
    const activated = [];
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler: () => activated.push('reply') },
        { label: 'Copy Text', action: 'copy', handler: () => activated.push('copy') },
        { label: 'Delete', action: 'delete', danger: true, handler: () => activated.push('delete') },
    ]);
    const rows = menuItems();

    key(document, { key: 'ArrowDown' });
    assert.equal(document.activeElement === rows[1], true,
        'ArrowDown moves focus to the second menuitem');

    key(document, { key: 'Enter' });
    assert.deepEqual(activated, ['copy'], 'Enter runs the focused row handler only');
    assert.equal(document.getElementById('context-menu').classList.contains('hidden'), true,
        'activation closes the menu');
    assert.equal(document.activeElement?.id, 'opener',
        'focus returns to the element that opened the menu');
});

test('Space activates the focused menuitem too', () => {
    mount();
    const activated = [];
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler: () => activated.push('reply') },
    ]);

    key(document, { key: ' ' });
    assert.deepEqual(activated, ['reply'], 'Space runs the focused row handler');
    assert.equal(document.getElementById('context-menu').classList.contains('hidden'), true,
        'activation closes the menu');
});

test('Enter does not activate a loading placeholder', () => {
    mount();
    const activated = [];
    ContextMenu.show(100, 100, [
        { separator: true },
        { loading: true, label: 'Loading...', action: 'loading', handler: () => activated.push('loading') },
    ]);

    key(document, { key: 'Enter' });
    assert.deepEqual(activated, [], 'a loading row has no actionable handler');
});
