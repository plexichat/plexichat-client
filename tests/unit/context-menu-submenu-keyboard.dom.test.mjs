// Usability/a11y regression: the shared context menu renders submenu parents
// (role="menuitem" + aria-haspopup="menu"), but the only keyboard path into a
// submenu was Enter/Space and there was no way back out of it: ArrowRight did
// nothing, ArrowLeft did nothing, and Escape closed the whole menu instead of
// folding the topmost submenu back into its parent. The submenu was a one-way
// keyboard trap. This pins the ARIA menu keys (Right opens, Left/Escape fold
// back one level) plus first-letter type-ahead.
//
// Assertions are scalar (labels, identity, booleans) and never deep-diff a
// happy-dom DOM object.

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
    ContextMenu._levels = [];
    ContextMenu._typeBuffer = '';
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    ContextMenu._cachedFirstChild = null;
    ContextMenu._cachedChildCount = -1;
    document.getElementById('opener').focus();
    return menu;
}

mount();
ContextMenu.init();

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

function rows() {
    return Array.from(document.querySelectorAll('#context-menu .context-menu-item:not(.loading-item)'));
}

function labelOf(element) {
    return (element?.querySelector?.('.context-menu-label')?.textContent || '').trim();
}

function showSubmenuMenu() {
    mount();
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler() {} },
        {
            label: 'Remind me',
            action: 'remind-me',
            children: [
                { label: 'In 1 hour', action: 'remind-one-hour', handler() {} },
                { label: 'Tomorrow', action: 'remind-tomorrow', handler() {} },
            ],
        },
    ]);
    // Move the roving focus from Reply onto the submenu parent.
    key(document, { key: 'ArrowDown' });
    return rows()[1];
}

test('ArrowRight opens the focused submenu and focuses its first child', () => {
    const parent = showSubmenuMenu();
    assert.equal(document.activeElement === parent, true, 'the parent row owns focus');

    key(document, { key: 'ArrowRight' });

    assert.deepEqual(rows().map(labelOf), ['In 1 hour', 'Tomorrow'],
        'the submenu replaced the parent rows');
    assert.equal(document.activeElement === rows()[0], true,
        'focus lands on the first submenu item');
    ContextMenu.hide();
});

test('ArrowLeft folds the submenu back onto its parent row', () => {
    showSubmenuMenu();
    key(document, { key: 'ArrowRight' });
    assert.deepEqual(rows().map(labelOf), ['In 1 hour', 'Tomorrow'],
        'precondition: the submenu is open');

    key(document, { key: 'ArrowLeft' });

    assert.deepEqual(rows().map(labelOf), ['Reply', 'Remind me'],
        'the parent menu is restored');
    assert.equal(labelOf(document.activeElement), 'Remind me',
        'focus returns to the row that opened the submenu');
    ContextMenu.hide();
});

test('Escape closes only the topmost menu, then the root restores the trigger', () => {
    showSubmenuMenu();
    const menu = document.getElementById('context-menu');
    key(document, { key: 'ArrowRight' });
    assert.equal(rows().length, 2, 'precondition: the submenu is open');

    key(document, { key: 'Escape' });

    assert.equal(menu.classList.contains('hidden'), false,
        'the root menu stays open while only the submenu is dismissed');
    assert.deepEqual(rows().map(labelOf), ['Reply', 'Remind me'],
        'the parent menu is restored');
    assert.equal(labelOf(document.activeElement), 'Remind me',
        'focus returns to the parent row');

    key(document, { key: 'Escape' });

    assert.equal(menu.classList.contains('hidden'), true, 'the second Escape closes the root');
    assert.equal(document.activeElement?.id, 'opener', 'focus returns to the trigger');
});

test('typing a letter jumps to the next matching menu row', () => {
    mount();
    ContextMenu.show(100, 100, [
        { label: 'Reply', action: 'reply', handler() {} },
        { label: 'Copy Text', action: 'copy', handler() {} },
        { label: 'Delete', action: 'delete', handler() {} },
    ]);

    key(document, { key: 'd' });

    assert.equal(labelOf(document.activeElement), 'Delete',
        'type-ahead moved focus to the first row starting with "d"');
    ContextMenu.hide();
});
