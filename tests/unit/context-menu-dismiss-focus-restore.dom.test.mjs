// UX regression: dismissing a context menu by clicking another control used
// to yank focus back to the element that opened the menu. Browsers focus the
// pressed control on mousedown, before the click bubbles to the document
// listener that calls ContextMenu.hide(); hide() then unconditionally
// refocused the opener, so the control the user just clicked (the composer,
// a button, ...) never received focus. Focus must only be restored while the
// menu still owns it (Escape / Tab / keyboard activation). Assertions are
// scalar (class membership, focus identity) and never deep-diff a happy-dom
// DOM object.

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
        <input id="composer">
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const menu = document.getElementById('context-menu');
    Object.defineProperty(menu, 'offsetWidth', { value: 220, configurable: true });
    Object.defineProperty(menu, 'offsetHeight', { value: 120, configurable: true });
    ContextMenu.element = menu;
    ContextMenu._isOpen = false;
    ContextMenu._previouslyFocused = null;
    ContextMenu._activeIndex = -1;
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    ContextMenu._cachedFirstChild = null;
    ContextMenu._cachedChildCount = -1;
    const opener = document.getElementById('opener');
    opener.focus();
    return { menu, opener, composer: document.getElementById('composer') };
}

// init() registers the document-level click/keydown listeners once. Later
// mounts replace the body but the listeners persist, and ContextMenu.element
// is repointed at the new menu.
mount();
ContextMenu.init();

const items = [{ label: 'Copy Text', action: 'copy', handler() {} }];

test('clicking another control while the menu is open leaves focus on that control', () => {
    const { menu, opener, composer } = mount();
    ContextMenu.show(100, 100, items);
    assert.equal(menu.contains(document.activeElement), true,
        'focus starts on a menu row after the menu opens');

    // A browser focuses the pressed control on mousedown; the click then
    // bubbles to the document listener that dismisses the menu.
    composer.focus();
    composer.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

    assert.equal(menu.classList.contains('hidden'), true, 'the outside click dismisses the menu');
    assert.equal(document.activeElement === composer, true,
        'focus stays on the clicked control instead of jumping back to the opener');
    assert.equal(document.activeElement === opener, false, 'the opener does not steal focus');
});

test('Escape still returns focus to the menu opener', () => {
    const { opener } = mount();
    ContextMenu.show(100, 100, items);
    assert.equal(ContextMenu._isOpen, true, 'menu is open');

    document.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));

    assert.equal(ContextMenu._isOpen, false, 'Escape closes the menu');
    assert.equal(document.activeElement === opener, true,
        'Escape restores focus to the invoking control');
});

test('clicking a menu row still restores focus to the opener before the handler runs', () => {
    const { menu, opener } = mount();
    let focusOnOpenerInHandler = null;
    ContextMenu.show(100, 100, [{
        label: 'Copy Text',
        action: 'copy',
        handler: () => { focusOnOpenerInHandler = document.activeElement === opener; },
    }]);

    menu.querySelector('.context-menu-item').click();

    assert.equal(focusOnOpenerInHandler, true,
        'row activation restores the opener before running the action');
    assert.equal(document.activeElement === opener, true, 'focus ends on the opener');
});
